import { describe, expect, it } from 'vitest';

import { kindIconUrl, kindInitials } from '../kubeIcons';

describe('kubeIcon 图标表（对齐原版 KubeIcon 组件）', () => {
  it('常见 Kind 命中真实资源图标', () => {
    expect(kindIconUrl('Pod')).toBe('/assets/svg/pod-D_gBuA37.svg');
    expect(kindIconUrl('ConfigMap')).toBe('/assets/svg/cm-BTQtW9S1.svg');
    expect(kindIconUrl('Secret')).toBe('/assets/svg/secret-CFlkg_0C.svg');
    expect(kindIconUrl('Service')).toBe('/assets/svg/svc-C0_AWBXK.svg');
    expect(kindIconUrl('PersistentVolumeClaim')).toBe(
      '/assets/svg/pvc-IaULoke_.svg',
    );
  });

  it('复数形态与单数同图；Node 沿用原版的命名空间图标', () => {
    expect(kindIconUrl('Pods')).toBe(kindIconUrl('Pod'));
    expect(kindIconUrl('Deployments')).toBe(kindIconUrl('Deployment'));
    expect(kindIconUrl('Node')).toBe('/assets/svg/ns-CjFIj30p.svg');
  });

  it('未知 Kind 没有图标 ⇒ 走首字母兜底', () => {
    expect(kindIconUrl('FooBar')).toBeUndefined();
    expect(kindInitials('FooBar')).toBe('FB');
    expect(kindInitials('Pod')).toBe('POD');
    expect(kindInitials('')).toBe('?');
  });
});
