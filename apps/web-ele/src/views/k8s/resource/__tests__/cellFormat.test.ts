import { describe, expect, it } from 'vitest';

import {
  crdStatusOf,
  hpaStatusOf,
  networkPolicyTypeOf,
  pvcPhaseOf,
  secretTypeOf,
} from '../cellFormat';

/**
 * 原版标签口径单测 —— 规格来自原版前端产物：
 *   · HPA：index-DkGnlP7H.js + hpaListStatus-Dx8G90zN.js（只看 conditions 的判定算法）
 *   · CRD：index-D2fqRGxU.js（等级 → 标签类型 + 中文词条）
 *   · Secrets：index-DvsWNT0b.js（类型/不可修改标签）
 *   · NetworkPolicy：index-rES2Wrbq.js（策略类型标签）
 *   · PVC：index-CidEVpdl.js（状态标签）
 */
describe('原版单元格标签口径', () => {
  it('hPA 状态只看 conditions：没有 ScalingLimited 就是「正常」', () => {
    const hpa = {
      kind: 'HorizontalPodAutoscaler',
      status: {
        conditions: [
          { status: 'True', type: 'AbleToScale' },
          { status: 'True', type: 'ScalingActive' },
        ],
        currentReplicas: 3,
        desiredReplicas: 3,
      },
    };
    // 复刻此前按 currentReplicas >= maxReplicas 推算 ⇒ 会报「已到上限」，原版是「正常」
    expect(hpaStatusOf(hpa)).toEqual({ tagType: 'success', text: '正常' });
  });

  it('hPA 状态：ScalingLimited=True ⇒ 已达副本上限（TooFewReplicas ⇒ 已缩到下限）', () => {
    expect(
      hpaStatusOf({
        status: {
          conditions: [
            {
              reason: 'TooManyReplicas',
              status: 'True',
              type: 'ScalingLimited',
            },
          ],
        },
      }),
    ).toEqual({ tagType: 'info', text: '已达副本上限' });
    expect(
      hpaStatusOf({
        status: {
          conditions: [
            {
              reason: 'TooFewReplicas',
              status: 'True',
              type: 'ScalingLimited',
            },
          ],
        },
      }),
    ).toEqual({ tagType: 'info', text: '已缩到下限' });
  });

  it('hPA 状态：条件为 False ⇒ 异常；Unknown ⇒ 状态待确认；无条件 ⇒ 未知', () => {
    expect(
      hpaStatusOf({
        status: { conditions: [{ status: 'False', type: 'AbleToScale' }] },
      }).text,
    ).toBe('异常');
    expect(
      hpaStatusOf({
        status: { conditions: [{ status: 'Unknown', type: 'ScalingActive' }] },
      }).text,
    ).toBe('状态待确认');
    expect(hpaStatusOf({ status: {} }).text).toBe('未知');
  });

  it('cRD 状态：Established=True ⇒ 已建立(success)；False ⇒ 未建立(danger)', () => {
    expect(
      crdStatusOf({
        status: { conditions: [{ status: 'True', type: 'Established' }] },
      }),
    ).toEqual({ tagType: 'success', text: '已建立' });
    expect(
      crdStatusOf({
        status: { conditions: [{ status: 'False', type: 'Established' }] },
      }).tagType,
    ).toBe('danger');
  });

  it('secret 类型：已知类型深色标签；未知类型用「typeUnknown」+ 原始类型', () => {
    const known = secretTypeOf({ type: 'helm.sh/release.v1' });
    expect(known.unknown).toBe(true);
    expect(known.text).toBe('typeUnknown');
    expect(known.raw).toBe('helm.sh/release.v1');

    const tls = secretTypeOf({ type: 'kubernetes.io/tls' });
    expect(tls.unknown).toBe(false);
    expect(tls.text).toBe('TLS');
    expect(tls.tagType).toBe('success');

    const opaque = secretTypeOf({ type: 'Opaque' });
    expect(opaque.text).toBe('Opaque');
  });

  it('networkPolicy 策略类型：双向/入站/出站', () => {
    expect(networkPolicyTypeOf({ spec: { policyTypes: ['Egress'] } })).toEqual({
      tagType: 'warning',
      text: '出站',
    });
    expect(
      networkPolicyTypeOf({ spec: { policyTypes: ['Ingress'] } }).text,
    ).toBe('入站');
    expect(
      networkPolicyTypeOf({ spec: { policyTypes: ['Ingress', 'Egress'] } })
        .text,
    ).toBe('双向');
  });

  it('pVC 状态标签：已绑定(success)/等待中(warning)/已丢失(danger)', () => {
    expect(pvcPhaseOf({ status: { phase: 'Bound' } })).toEqual({
      tagType: 'success',
      text: '已绑定',
    });
    expect(pvcPhaseOf({ status: { phase: 'Pending' } }).tagType).toBe(
      'warning',
    );
    expect(pvcPhaseOf({ status: { phase: 'Lost' } }).text).toBe('已丢失');
  });
});
