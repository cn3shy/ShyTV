export type RecommendSourceValue = 'douban' | 'bangumi' | 'hot-list';

/**
 * 部署者通过 DEFAULT_RECOMMEND_SOURCE 环境变量指定的首页推荐数据源默认值。
 * 可选值：douban（豆瓣热门）/ bangumi（Bangumi 新番放送）/ hot-list（影视热榜）。
 * 未配置返回 undefined（沿用内置默认 hot-list）；取值非法时告警并忽略，不影响站点运行。
 */
export function getEnvRecommendSource(): RecommendSourceValue | undefined {
  const raw = process.env.DEFAULT_RECOMMEND_SOURCE?.trim().toLowerCase();
  if (!raw) return undefined;
  if (raw === 'douban' || raw === 'bangumi' || raw === 'hot-list') return raw;
  console.warn(
    '[LibreTV] DEFAULT_RECOMMEND_SOURCE 取值无效，已忽略（可选 douban / bangumi / hot-list）：',
    raw
  );
  return undefined;
}

/**
 * 部署者通过 DISABLE_RECOMMEND 环境变量强制关闭首页推荐区（设为 1 或 true）。
 * 与 DEFAULT_RECOMMEND_SOURCE 的「默认值」语义不同：这是站点级硬开关，
 * 对所有访客生效（不渲染推荐区，设置里对应条目一并隐藏），移除该变量即恢复。
 */
export function isRecommendDisabled(): boolean {
  const raw = process.env.DISABLE_RECOMMEND?.trim().toLowerCase();
  return raw === '1' || raw === 'true';
}
