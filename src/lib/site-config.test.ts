import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SITE_LOGO,
  DEFAULT_SITE_NAME,
  getSiteConfig,
  parseHexColor,
  toPublicSiteConfig,
} from './site-config';

/**
 * 站点品牌配置单测：默认值、名称清洗、主色解析与 CSS 变量推导
 * （hover / 对比文字色 / 品牌渐变）、非法值回退。
 */

describe('parseHexColor', () => {
  it('解析 #RGB 与 #RRGGBB（可省略 #）', () => {
    expect(parseHexColor('#fff')).toEqual([255, 255, 255]);
    expect(parseHexColor('7c3aed')).toEqual([124, 58, 237]);
    expect(parseHexColor('#00b8e6')).toEqual([0, 184, 230]);
  });

  it('非法颜色返回 null', () => {
    expect(parseHexColor('')).toBeNull();
    expect(parseHexColor(undefined)).toBeNull();
    expect(parseHexColor('#12')).toBeNull();
    expect(parseHexColor('red')).toBeNull();
    expect(parseHexColor('#zzzzzz')).toBeNull();
    expect(parseHexColor('rgb(1,2,3)')).toBeNull();
  });
});

describe('getSiteConfig', () => {
  it('未配置任何变量时返回默认值（Logo 固定为默认图标）', () => {
    const config = getSiteConfig({});
    expect(config.name).toBe(DEFAULT_SITE_NAME);
    expect(config.logo).toBe(DEFAULT_SITE_LOGO);
    expect(config.accentColor).toBeNull();
    expect(config.themeCss).toBe('');
    expect(config.themeColor).toBe('#0b101a');
  });

  it('SITE_NAME 去除首尾空白与控制字符，空值回落默认', () => {
    expect(getSiteConfig({ SITE_NAME: '  ShyTV  ' }).name).toBe('ShyTV');
    expect(getSiteConfig({ SITE_NAME: 'Shy\nTV' }).name).toBe('Shy TV');
    expect(getSiteConfig({ SITE_NAME: '   ' }).name).toBe(DEFAULT_SITE_NAME);
  });

  it('忽略已移除的 SITE_LOGO / SITE_THEME 变量', () => {
    const config = getSiteConfig({
      SITE_LOGO: '/logo.png',
      SITE_THEME: 'light',
    });
    expect(config.logo).toBe(DEFAULT_SITE_LOGO);
    expect(config.themeColor).toBe('#0b101a');
  });

  it('SITE_ACCENT_COLOR 生成亮/暗两套 CSS 变量覆盖并规范化颜色', () => {
    const config = getSiteConfig({ SITE_ACCENT_COLOR: '#7C3AED' });
    expect(config.accentColor).toBe('#7c3aed');
    expect(config.themeColor).toBe('#7c3aed');
    // 主色以 RGB 三元组写入（供 Tailwind 的 <alpha-value> 注入透明度）
    expect(config.themeCss).toContain('html:root{--c-accent:124 58 237;');
    expect(config.themeCss).toContain('--c-brand-from:124 58 237;');
    expect(config.themeCss).toContain('--c-brand-to:');
    expect(config.themeCss).toContain('html.dark{--c-accent:124 58 237;');
    // 亮色 hover 变暗、暗色 hover 变亮
    const root = config.themeCss.slice(config.themeCss.indexOf('html:root'), config.themeCss.indexOf('html.dark'));
    const dark = config.themeCss.slice(config.themeCss.indexOf('html.dark'));
    const rootHover = root.match(/--c-accent-hover:(\d+ \d+ \d+)/)?.[1];
    const darkHover = dark.match(/--c-accent-hover:(\d+ \d+ \d+)/)?.[1];
    expect(rootHover).toBeTruthy();
    expect(darkHover).toBeTruthy();
    expect(rootHover).not.toBe(darkHover);
  });

  it('暗色主色自动选白色文字，亮黄主色自动选深色文字', () => {
    const blue = getSiteConfig({ SITE_ACCENT_COLOR: '#2563eb' });
    expect(blue.themeCss).toContain('--c-on-accent:255 255 255;');
    const yellow = getSiteConfig({ SITE_ACCENT_COLOR: '#facc15' });
    expect(yellow.themeCss).toContain('--c-on-accent:8 19 31;');
  });

  it('非法主色被忽略并回报警，回退内置配色', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const config = getSiteConfig({ SITE_ACCENT_COLOR: 'blue' });
    expect(config.accentColor).toBeNull();
    expect(config.themeCss).toBe('');
    expect(config.themeColor).toBe('#0b101a');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('toPublicSiteConfig 只暴露客户端需要的字段', () => {
    const config = getSiteConfig({
      SITE_NAME: 'ShyTV',
      SITE_ACCENT_COLOR: '#00b8e6',
    });
    expect(toPublicSiteConfig(config)).toEqual({
      name: 'ShyTV',
      logo: DEFAULT_SITE_LOGO,
      accentColor: '#00b8e6',
    });
  });
});
