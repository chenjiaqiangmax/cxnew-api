package model

import (
	"os"
	"testing"

	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

// useModelStatusDB 用与 system_task_test 相同的多方言方式准备一个只含本次
// 涉及表的测试库。没有配置 MySQL / PostgreSQL DSN 时那两个子用例会跳过，
// 此时只验证了 SQLite，不能当作三库兼容的证明。
func useModelStatusDB(t *testing.T, dialect string) *gorm.DB {
	t.Helper()
	var dialector gorm.Dialector
	switch dialect {
	case "sqlite":
		dialector = sqlite.Open(":memory:")
	case "mysql":
		dsn := os.Getenv("TEST_MYSQL_DSN")
		if dsn == "" {
			t.Skip("TEST_MYSQL_DSN is not configured")
		}
		dialector = mysql.Open(dsn)
	case "postgres":
		dsn := os.Getenv("TEST_POSTGRES_DSN")
		if dsn == "" {
			t.Skip("TEST_POSTGRES_DSN is not configured")
		}
		dialector = postgres.Open(dsn)
	}
	// 三种方言统一带前缀创建自己的表，避免在共享实例上盖掉真实数据；
	// 生产查询用 GORM 模型生成表名，所以前缀同样生效。
	db, err := gorm.Open(dialector, &gorm.Config{NamingStrategy: schema.NamingStrategy{TablePrefix: "status_test_"}})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	previousDB := DB
	DB = db
	t.Cleanup(func() {
		DB = previousDB
		require.NoError(t, db.Migrator().DropTable(&PerfMetric{}, &Ability{}, &Model{}, &Vendor{}))
		require.NoError(t, sqlDB.Close())
	})
	require.NoError(t, db.AutoMigrate(&PerfMetric{}, &Ability{}, &Model{}, &Vendor{}))
	return db
}

func TestGetModelStatusBucketsAggregatesByGroupAndModel(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			db := useModelStatusDB(t, dialect)

			metrics := []PerfMetric{
				{ModelName: "gpt-4o", Group: "default", BucketTs: 1000, RequestCount: 40, SuccessCount: 39, TotalLatencyMs: 42000, TtftSumMs: 12000, TtftCount: 40, OutputTokens: 6000, GenerationMs: 30000},
				{ModelName: "gpt-4o", Group: "default", BucketTs: 2000, RequestCount: 35, SuccessCount: 34, TotalLatencyMs: 38000, TtftSumMs: 11000, TtftCount: 35, OutputTokens: 9000, GenerationMs: 45000},
				// 不在传入的分组里，不应出现在结果中
				{ModelName: "gpt-4o", Group: "vip", BucketTs: 1000, RequestCount: 70, SuccessCount: 52, TotalLatencyMs: 50000, TtftSumMs: 15000, TtftCount: 70},
				// 桶在时间窗外
				{ModelName: "gpt-4o", Group: "default", BucketTs: 10, RequestCount: 10, SuccessCount: 10, TotalLatencyMs: 1000, TtftSumMs: 300, TtftCount: 10},
			}
			require.NoError(t, db.Create(&metrics).Error)

			buckets, err := GetModelStatusBuckets([]string{"default"}, 100, 3000)
			require.NoError(t, err)
			require.Len(t, buckets, 1)
			bucket := buckets[0]
			assert.Equal(t, "default", bucket.Group)
			assert.Equal(t, "gpt-4o", bucket.ModelName)
			assert.Equal(t, int64(75), bucket.RequestCount)
			assert.Equal(t, int64(73), bucket.SuccessCount)
			assert.Equal(t, int64(80000), bucket.TotalLatencyMs)
			assert.Equal(t, int64(23000), bucket.TtftSumMs)
			assert.Equal(t, int64(75), bucket.TtftCount)
			assert.Equal(t, int64(15000), bucket.OutputTokens)
			assert.Equal(t, int64(75000), bucket.GenerationMs)
			assert.Equal(t, int64(2000), bucket.LastBucketTs)
		})
	}
}

func TestGetEnabledGroupModelPairsKeepsOnlyEnabledModels(t *testing.T) {
	db := useModelStatusDB(t, "sqlite")

	abilities := []Ability{
		{Group: "default", Model: "gpt-4o", ChannelId: 1, Enabled: true},
		{Group: "default", Model: "disabled-model", ChannelId: 1, Enabled: false},
		{Group: "vip", Model: "gpt-4o-mini", ChannelId: 2, Enabled: true},
		{Group: "other", Model: "hidden", ChannelId: 3, Enabled: true},
	}
	require.NoError(t, db.Create(&abilities).Error)

	pairs, err := GetEnabledGroupModelPairs([]string{"default", "vip"})
	require.NoError(t, err)
	assert.ElementsMatch(t, []GroupModelPair{
		{Group: "default", Model: "gpt-4o"},
		{Group: "vip", Model: "gpt-4o-mini"},
	}, pairs)
}

func TestResolveModelVendorsUsesModelSquareRuleOrder(t *testing.T) {
	db := useModelStatusDB(t, "sqlite")

	vendors := []Vendor{
		{Id: 1, Name: "OpenAI"},
		{Id: 2, Name: "Anthropic"},
	}
	require.NoError(t, db.Create(&vendors).Error)
	models := []Model{
		{ModelName: "gpt-4o", VendorID: 1, NameRule: NameRuleExact},
		// 前缀规则应匹配 gpt-5-mini，但不得盖掉精确匹配的 gpt-4o
		{ModelName: "gpt-", VendorID: 2, NameRule: NameRulePrefix},
	}
	require.NoError(t, db.Create(&models).Error)

	resolved, err := ResolveModelVendors([]string{"gpt-4o", "gpt-5-mini", "unknown-model"})
	require.NoError(t, err)
	require.Len(t, resolved, 3)
	assert.Equal(t, "OpenAI", resolved[0].VendorName)
	assert.Equal(t, "Anthropic", resolved[1].VendorName)
	// 没有任何元数据命中时留空，由展示层归到「未标注供应商」。
	assert.Equal(t, "", resolved[2].VendorName)
}
