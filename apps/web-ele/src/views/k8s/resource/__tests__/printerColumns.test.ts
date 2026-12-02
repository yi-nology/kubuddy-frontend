import { describe, expect, it } from 'vitest';

import {
  buildPrinterColumns,
  evalJsonPath,
  fillPrinterCells,
  formatPrinterCell,
  printerColumnField,
} from '../printerColumns';

/**
 * crd-printer-columns 的列构造与 JSONPath 取值。
 *
 * 夹具是 **43 环境真实返回**（2026-12-02，clusterId a1nexfdjki68）：
 *   GET /api/cluster.kuboard.cn/v4/cluster-cache/crd-printer-columns?apiGroup=…&resource=…
 * 直接用真实 payload，避免「自造夹具证明自造实现」。
 */

/** gateway.networking.k8s.io/gatewayclasses 的真实返回。 */
const GATEWAY_CLASSES = [
  {
    description: '',
    format: '',
    jsonPath: '.spec.controllerName',
    name: 'Controller',
    priority: 0,
    type: 'string',
  },
  {
    description: '',
    format: '',
    jsonPath: '.status.conditions[?(@.type=="Accepted")].status',
    name: 'Accepted',
    priority: 0,
    type: 'string',
  },
  {
    description: '',
    format: '',
    jsonPath: '.metadata.creationTimestamp',
    name: 'Age',
    priority: 0,
    type: 'date',
  },
  {
    description: '',
    format: '',
    jsonPath: '.spec.description',
    name: 'Description',
    priority: 1,
    type: 'string',
  },
];

/** gateway.networking.k8s.io/gateways 的真实返回（含 [*] 通配）。 */
const GATEWAYS = [
  {
    description: '',
    format: '',
    jsonPath: '.spec.gatewayClassName',
    name: 'Class',
    priority: 0,
    type: 'string',
  },
  {
    description: '',
    format: '',
    jsonPath: '.status.addresses[*].value',
    name: 'Address',
    priority: 0,
    type: 'string',
  },
];

/** monitoring.coreos.com/prometheuses 的真实返回（带空格 + 单引号的过滤）。 */
const PROMETHEUSES = [
  {
    description: 'The version of Prometheus',
    format: '',
    jsonPath: '.spec.version',
    name: 'Version',
    priority: 0,
    type: 'string',
  },
  {
    description: 'The number of desired replicas',
    format: '',
    jsonPath: '.spec.replicas',
    name: 'Desired',
    priority: 0,
    type: 'integer',
  },
  {
    description: '',
    format: '',
    jsonPath: ".status.conditions[?(@.type == 'Reconciled')].status",
    name: 'Reconciled',
    priority: 0,
    type: 'string',
  },
  {
    description: '',
    format: '',
    jsonPath: '.status.paused',
    name: 'Paused',
    priority: 1,
    type: 'boolean',
  },
];

/** 一个真实形态的 GatewayClass 对象（只留用到的字段）。 */
const GATEWAY_CLASS_OBJECT = {
  metadata: { creationTimestamp: '2026-11-01T00:00:00Z', name: 'traefik' },
  spec: {
    controllerName: 'traefik.io/gateway-controller',
    description: '由 Traefik 提供的默认网关类',
  },
  status: {
    conditions: [
      { status: 'True', type: 'Accepted' },
      { status: 'False', type: 'SupportedVersion' },
    ],
  },
};

/** 一个真实形态的 Gateway 对象。 */
const GATEWAY_OBJECT = {
  metadata: { creationTimestamp: '2026-11-02T00:00:00Z', name: 'gw' },
  spec: { gatewayClassName: 'traefik' },
  status: { addresses: [{ type: 'IPAddress', value: '10.60.226.43' }] },
};

describe('buildPrinterColumns', () => {
  it('精简列跳过 Age（固定列已有）与 priority>0 的列', () => {
    const defs = buildPrinterColumns(GATEWAY_CLASSES, false);
    expect(defs.map((d) => d.title)).toEqual(['Controller', 'Accepted']);
  });

  it('完整列包含 priority>0 的列，Age 仍然跳过', () => {
    const defs = buildPrinterColumns(GATEWAY_CLASSES, true);
    expect(defs.map((d) => d.title)).toEqual([
      'Controller',
      'Accepted',
      'Description',
    ]);
  });

  it('[*] 通配路径也能成列（gateways 真实返回）', () => {
    expect(buildPrinterColumns(GATEWAYS, false).map((d) => d.title)).toEqual([
      'Class',
      'Address',
    ]);
  });

  it('字段名不含 vxe 会当路径语法解析的字符', () => {
    for (const def of buildPrinterColumns(PROMETHEUSES, true)) {
      expect(def.field).not.toMatch(/[.[\]]/);
    }
    expect(
      printerColumnField('.status.conditions[?(@.type=="Accepted")].status'),
    ).toBe('crd_status_conditions_type_Accepted_status');
  });

  it('名字与固定列重名时跳过（name/namespace/operation…）', () => {
    const defs = buildPrinterColumns(
      [
        {
          description: '',
          format: '',
          jsonPath: '.data.name',
          name: 'Name',
          priority: 0,
          type: 'string',
        },
        {
          description: '',
          format: '',
          jsonPath: '.data.ns',
          name: 'namespace',
          priority: 0,
          type: 'string',
        },
      ],
      true,
    );
    expect(defs).toHaveLength(0);
  });
});

describe('evalJsonPath', () => {
  it('点号路径取单值', () => {
    expect(evalJsonPath(GATEWAY_CLASS_OBJECT, '.spec.controllerName')).toBe(
      'traefik.io/gateway-controller',
    );
  });

  it('方括号过滤（双引号、无空格）只取第一个命中', () => {
    expect(
      evalJsonPath(
        GATEWAY_CLASS_OBJECT,
        '.status.conditions[?(@.type=="Accepted")].status',
      ),
    ).toBe('True');
  });

  it('方括号过滤（单引号、两侧带空格，真实 CRD 写法）', () => {
    const prometheus = {
      status: {
        conditions: [
          { status: 'False', type: 'Available' },
          { status: 'True', type: 'Reconciled' },
        ],
      },
    };
    expect(
      evalJsonPath(
        prometheus,
        ".status.conditions[?(@.type == 'Reconciled')].status",
      ),
    ).toBe('True');
  });

  it('[*] 通配后继续取子键，只取第一个命中', () => {
    expect(evalJsonPath(GATEWAY_OBJECT, '.status.addresses[*].value')).toBe(
      '10.60.226.43',
    );
  });

  it('无通配的单值路径原样返回（数组也原样）', () => {
    const route = { spec: { hostnames: ['a.example.com', 'b.example.com'] } };
    expect(evalJsonPath(route, '.spec.hostnames')).toEqual([
      'a.example.com',
      'b.example.com',
    ]);
  });

  it('表达不了的写法返回 undefined（不假装取到值）', () => {
    expect(
      evalJsonPath(GATEWAY_OBJECT, '.status.addresses[?(@.x>1)].value'),
    ).toBe(undefined);
    expect(evalJsonPath(GATEWAY_OBJECT, 'status.addresses')).toBe(undefined);
  });
});

describe('formatPrinterCell', () => {
  it('空值给 -，短文本原样，超 80 字符截断加省略号', () => {
    expect(formatPrinterCell(undefined, 'string')).toBe('-');
    expect(formatPrinterCell('', 'string')).toBe('-');
    expect(formatPrinterCell(3, 'integer')).toBe('3');
    expect(formatPrinterCell(false, 'boolean')).toBe('false');
    expect(formatPrinterCell('x'.repeat(80), 'string')).toHaveLength(80);
    expect(formatPrinterCell('x'.repeat(81), 'string')).toBe(
      `${'x'.repeat(80)}…`,
    );
  });
});

describe('fillPrinterCells', () => {
  it('把打印列的值写成行的扁平字段', () => {
    const row: Record<string, any> = {
      __raw: GATEWAY_CLASS_OBJECT,
      name: 'traefik',
    };
    const defs = buildPrinterColumns(GATEWAY_CLASSES, false);
    fillPrinterCells(row, defs);
    expect(row.crd_spec_controllerName).toBe('traefik.io/gateway-controller');
    expect(row.crd_status_conditions_type_Accepted_status).toBe('True');
  });
});
