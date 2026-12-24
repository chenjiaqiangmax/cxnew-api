package controller

import (
	"net/http"
	"sort"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/perf_metrics_setting"

	"github.com/gin-gonic/gin"
)

// 未配置元数据、或元数据没绑定供应商的模型，归到这个名字下展示。
// 它不是一个真实的 Vendor 记录，只是让这类模型有地方可去，不至于消失。
const unassignedVendorName = "Unassigned vendor"

type modelStatusModel struct {
	Model        string  `json:"model"`
	RequestCount int64   `json:"request_count"`
	SuccessCount int64   `json:"success_count"`
	SuccessRate  float64 `json:"success_rate"`
	AvgLatencyMs int64   `json:"avg_latency_ms"`
	AvgTtftMs    int64   `json:"avg_ttft_ms"`
	AvgTps       float64 `json:"avg_tps"`
	LastBucketTs int64   `json:"last_bucket_ts"`
}

type modelStatusGroup struct {
	Group string `json:"group"`
	// GroupRatio 与模型广场同一口径：分组基础倍率，当前用户分组有专属覆盖时取覆盖值。
	GroupRatio float64            `json:"group_ratio"`
	AvgTps     float64            `json:"avg_tps"`
	Models     []modelStatusModel `json:"models"`
}

// modelStatusVendor 是最外层：供应商 → 分组 → 模型，与模型广场同一层级口径。
type modelStatusVendor struct {
	Vendor string             `json:"vendor"`
	Groups []modelStatusGroup `json:"groups"`
}

type modelStatusResponse struct {
	WindowStart    int64               `json:"window_start"`
	WindowEnd      int64               `json:"window_end"`
	GeneratedAt    int64               `json:"generated_at"`
	MetricsEnabled bool                `json:"metrics_enabled"`
	Vendors        []modelStatusVendor `json:"vendors"`
}

func modelStatusWindow(hours int) (int64, int64) {
	if hours < 1 || hours > 168 {
		hours = 24
	}
	// 窗口末端是当前时刻，起点按整小时回退，读到的桶与性能指标页一致。
	endTs := time.Now().Unix()
	return endTs - int64(hours)*3600, endTs
}

// GetModelStatus 返回当前用户可用分组下的「供应商 → 分组 → 模型」状态。
//
// 只读：不触发上游探测，也不读写渠道配置。分组范围由
// service.GetUserUsableGroups 决定，普通用户看不到自己分组之外的模型。
func GetModelStatus(c *gin.Context) {
	hours := 24
	if raw := c.Query("hours"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			hours = parsed
		}
	}
	startTs, endTs := modelStatusWindow(hours)

	userGroup := common.GetContextKeyString(c, constant.ContextKeyUserGroup)
	usableGroups := service.GetUserUsableGroups(userGroup)
	groups := make([]string, 0, len(usableGroups))
	for group := range usableGroups {
		groups = append(groups, group)
	}
	sort.Strings(groups)

	resp := modelStatusResponse{
		WindowStart:    startTs,
		WindowEnd:      endTs,
		GeneratedAt:    time.Now().Unix(),
		MetricsEnabled: perf_metrics_setting.GetSetting().Enabled,
		Vendors:        make([]modelStatusVendor, 0),
	}

	// 骨架先建好：即使统计功能关闭，供应商与模型清单也照常列出，
	// 前端才能分别提示「统计未开启」和「该分组无模型」这两件不同的事。
	pairs, err := model.GetEnabledGroupModelPairs(groups)
	if err != nil {
		common.ApiErrorStatus(c, http.StatusInternalServerError, err)
		return
	}

	modelNames := make([]string, 0, len(pairs))
	for _, pair := range pairs {
		modelNames = append(modelNames, pair.Model)
	}
	vendors, err := model.ResolveModelVendors(modelNames)
	if err != nil {
		common.ApiErrorStatus(c, http.StatusInternalServerError, err)
		return
	}
	vendorOf := make(map[string]string, len(vendors))
	for _, item := range vendors {
		if item.VendorName == "" {
			vendorOf[item.ModelName] = unassignedVendorName
			continue
		}
		vendorOf[item.ModelName] = item.VendorName
	}

	// 以「供应商 + 分组 + 模型」为骨架，后续把统计值挂上去。
	type modelKey struct{ vendor, group, model string }
	models := make(map[modelKey]*modelStatusModel, len(pairs))
	groupSet := make(map[string]map[string]struct{}, len(pairs))
	for _, pair := range pairs {
		vendorName := vendorOf[pair.Model]
		if vendorName == "" {
			vendorName = unassignedVendorName
		}
		key := modelKey{vendor: vendorName, group: pair.Group, model: pair.Model}
		if _, exists := models[key]; exists {
			continue
		}
		models[key] = &modelStatusModel{Model: pair.Model}
		if _, ok := groupSet[vendorName]; !ok {
			groupSet[vendorName] = make(map[string]struct{})
		}
		groupSet[vendorName][pair.Group] = struct{}{}
	}

	byGroupModel := map[string]model.ModelStatusBucket{}
	if resp.MetricsEnabled {
		buckets, err := model.GetModelStatusBuckets(groups, startTs, endTs)
		if err != nil {
			common.ApiErrorStatus(c, http.StatusInternalServerError, err)
			return
		}
		// perf_metrics 里出现、但 abilities 里已不存在的组合（模型刚从渠道移除）
		// 直接忽略：该模型已不可路由，展示它是误导。
		for _, bucket := range buckets {
			byGroupModel[bucket.Group+"\x00"+bucket.ModelName] = bucket
		}
		for key, entry := range models {
			bucket, ok := byGroupModel[key.group+"\x00"+key.model]
			if !ok {
				continue
			}
			entry.RequestCount = bucket.RequestCount
			entry.SuccessCount = bucket.SuccessCount
			entry.LastBucketTs = bucket.LastBucketTs
			if bucket.RequestCount > 0 {
				entry.SuccessRate = roundTo2(float64(bucket.SuccessCount) / float64(bucket.RequestCount) * 100)
				entry.AvgLatencyMs = bucket.TotalLatencyMs / bucket.RequestCount
			}
			if bucket.TtftCount > 0 {
				entry.AvgTtftMs = bucket.TtftSumMs / bucket.TtftCount
			}
			entry.AvgTps = modelStatusTps(bucket.OutputTokens, bucket.GenerationMs)
		}
	}

	vendorNames := make([]string, 0, len(groupSet))
	for vendorName := range groupSet {
		vendorNames = append(vendorNames, vendorName)
	}
	sort.Strings(vendorNames)

	for _, vendorName := range vendorNames {
		groupNames := make([]string, 0, len(groupSet[vendorName]))
		for groupName := range groupSet[vendorName] {
			groupNames = append(groupNames, groupName)
		}
		sort.Strings(groupNames)

		vendorEntry := modelStatusVendor{Vendor: vendorName, Groups: make([]modelStatusGroup, 0, len(groupNames))}
		for _, groupName := range groupNames {
			groupModels := make([]modelStatusModel, 0)
			var outputTokens, generationMs int64
			for _, pair := range pairs {
				if pair.Group != groupName {
					continue
				}
				owner := vendorOf[pair.Model]
				if owner == "" {
					owner = unassignedVendorName
				}
				if owner != vendorName {
					continue
				}
				entry, ok := models[modelKey{vendor: vendorName, group: groupName, model: pair.Model}]
				if !ok {
					continue
				}
				groupModels = append(groupModels, *entry)
				if bucket, ok := byGroupModel[groupName+"\x00"+pair.Model]; ok {
					outputTokens += bucket.OutputTokens
					generationMs += bucket.GenerationMs
				}
			}
			// 有流量的模型排前面，同流量按名字排，界面顺序稳定可预期。
			sort.SliceStable(groupModels, func(i, j int) bool {
				if groupModels[i].RequestCount != groupModels[j].RequestCount {
					return groupModels[i].RequestCount > groupModels[j].RequestCount
				}
				return groupModels[i].Model < groupModels[j].Model
			})
			groupRatio := service.GetUserGroupRatio(userGroup, groupName)
			vendorEntry.Groups = append(vendorEntry.Groups, modelStatusGroup{
				Group:      groupName,
				GroupRatio: groupRatio,
				AvgTps:     modelStatusTps(outputTokens, generationMs),
				Models:     groupModels,
			})
		}
		resp.Vendors = append(resp.Vendors, vendorEntry)
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    resp,
	})
}

func roundTo2(value float64) float64 {
	return float64(int64(value*100+0.5)) / 100
}

// modelStatusTps 用与性能指标页相同的口径（output_tokens / generation_ms）
// 从 perf_metrics 已落库的字段得出 TPS；没有生成耗时的样本返回 0。
func modelStatusTps(outputTokens int64, generationMs int64) float64 {
	if outputTokens <= 0 || generationMs <= 0 {
		return 0
	}
	return roundTo2(float64(outputTokens) / (float64(generationMs) / 1000.0))
}
