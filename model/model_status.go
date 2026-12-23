package model

// 分组 × 模型状态的读取层。
//
// 数据全部来自两张已有表，不做任何上游探测：
//   - abilities   —— 哪个分组下配了哪些模型（渠道页/模型页同源）
//   - perf_metrics —— 每次转发结束时由 pkg/perf_metrics 采样一次、按小时桶累计的
//                    真实请求数/成功数/耗时，见 pkg/perf_metrics/metrics.go 的 RecordRelayResult
//
// 两者用「分组 + 模型名」做左连接：abilities 提供骨架，perf_metrics 提供表现。
// 这样「该分组有该模型但窗口内没有调用记录」也会以 request_count=0 出现，
// 而不是从页面上消失——「无检测记录」本身就是要展示的状态。

// ModelStatusBucket 是 perf_metrics 在一个时间窗口内按「分组 × 模型」聚合后的一行。
type ModelStatusBucket struct {
	Group          string `gorm:"column:group_name"`
	ModelName      string `gorm:"column:model_name"`
	RequestCount   int64  `gorm:"column:request_count"`
	SuccessCount   int64  `gorm:"column:success_count"`
	TotalLatencyMs int64  `gorm:"column:total_latency_ms"`
	TtftSumMs      int64  `gorm:"column:ttft_sum_ms"`
	TtftCount      int64  `gorm:"column:ttft_count"`
	OutputTokens   int64  `gorm:"column:output_tokens"`
	GenerationMs   int64  `gorm:"column:generation_ms"`
	LastBucketTs   int64  `gorm:"column:last_bucket_ts"`
}

// GetModelStatusBuckets 返回给定分组在 [startTs, endTs] 内按「分组 × 模型」聚合的表现。
//
// 只用了 SUM/MAX/GROUP BY，三库行为一致；group 是保留字，列名走 commonGroupCol。
// 结果列统一起别名（group_name / model_name），避免保留字作为扫描列名。
func GetModelStatusBuckets(groups []string, startTs int64, endTs int64) ([]ModelStatusBucket, error) {
	if len(groups) == 0 {
		return nil, nil
	}
	var buckets []ModelStatusBucket
	err := DB.Model(&PerfMetric{}).
		Select(commonGroupCol+" AS group_name, model_name, "+
			"SUM(request_count) AS request_count, SUM(success_count) AS success_count, "+
			"SUM(total_latency_ms) AS total_latency_ms, SUM(ttft_sum_ms) AS ttft_sum_ms, "+
			"SUM(ttft_count) AS ttft_count, SUM(output_tokens) AS output_tokens, "+
			"SUM(generation_ms) AS generation_ms, MAX(bucket_ts) AS last_bucket_ts").
		Where("bucket_ts >= ? AND bucket_ts <= ?", startTs, endTs).
		Where(commonGroupCol+" IN ?", groups).
		Group(commonGroupCol + ", model_name").
		Scan(&buckets).Error
	return buckets, err
}

// GroupModelPair 是 abilities 里一条「分组下启用该模型」的记录。
type GroupModelPair struct {
	Group string `gorm:"column:group_name"`
	Model string `gorm:"column:model_name"`
}

// GetEnabledGroupModelPairs 返回给定分组下已启用的 (分组, 模型) 组合。
//
// 这是状态表的骨架来源：渠道被停用或模型被移出后 abilities 里就不再出现，
// 因此页面上的模型清单与网关实际可路由的供给严格一致。
func GetEnabledGroupModelPairs(groups []string) ([]GroupModelPair, error) {
	if len(groups) == 0 {
		return nil, nil
	}
	var pairs []GroupModelPair
	err := DB.Model(&Ability{}).
		Select(commonGroupCol+" AS group_name, model AS model_name").
		Where("enabled = ?", true).
		Where(commonGroupCol+" IN ?", groups).
		Group(commonGroupCol + ", model").
		Scan(&pairs).Error
	return pairs, err
}

// ModelVendor 是「模型名 → 供应商」的解析结果。
type ModelVendor struct {
	ModelName  string `gorm:"column:model_name"`
	VendorID   int    `gorm:"column:vendor_id"`
	VendorName string `gorm:"column:vendor_name"`
}

// ResolveModelVendors 按模型广场同一套元数据匹配规则（精确 → 前缀 → 后缀 →
// 包含，先命中者优先）把具体模型名解析到供应商。
//
// 匹配规则必须与模型广场一致：同一批模型在两个页面被分到不同供应商，会让
// 运维以为数据出错。因此这里复用 model.ResolveModelMetadata，而不是再写一遍。
// 没有配置元数据或元数据没绑定供应商的模型，VendorName 留空，由上层归到
// 「未标注供应商」，不会凭空丢掉。
func ResolveModelVendors(names []string) ([]ModelVendor, error) {
	if len(names) == 0 {
		return nil, nil
	}
	var metas []Model
	if err := DB.Find(&metas).Error; err != nil {
		return nil, err
	}
	resolved := ResolveModelMetadata(metas, names)

	var vendors []Vendor
	if err := DB.Find(&vendors).Error; err != nil {
		return nil, err
	}
	vendorNames := make(map[int]string, len(vendors))
	for _, vendor := range vendors {
		vendorNames[vendor.Id] = vendor.Name
	}

	result := make([]ModelVendor, 0, len(names))
	for _, name := range names {
		entry := ModelVendor{ModelName: name}
		if meta, ok := resolved[name]; ok {
			entry.VendorID = meta.VendorID
			entry.VendorName = vendorNames[meta.VendorID]
		}
		result = append(result, entry)
	}
	return result, nil
}
