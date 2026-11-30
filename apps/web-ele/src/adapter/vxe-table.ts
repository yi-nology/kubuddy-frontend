import type { VxeTableGridOptions } from '@kubuddy/plugins/vxe-table';

import type { ComponentPropsMap, ComponentType } from './component';

import { h } from 'vue';

import {
  setupVbenVxeTable,
  useVbenVxeGrid as useGrid,
} from '@kubuddy/plugins/vxe-table';

import { ElButton, ElImage } from './element-plus';
import { initSetupVbenForm, useVbenForm } from './form';

// ⚠️ vben schema 表单引擎的全局注册放在这里（而不是 bootstrap）：
//   表格搜索表单是本项目**唯一**用到 schema 表单的地方，
//   而表格引擎本身就是按需加载的 ⇒ 登录页/首页不必下载 195KB 的表单引擎。
initSetupVbenForm();

setupVbenVxeTable({
  configVxeTable: (vxeUI) => {
    vxeUI.setConfig({
      grid: {
        align: 'center',
        border: false,
        columnConfig: {
          resizable: true,
        },
        minHeight: 180,
        formConfig: {
          // 全局禁用vxe-table的表单配置，使用formOptions
          enabled: false,
        },
        proxyConfig: {
          autoLoad: true,
          response: {
            result: 'items',
            total: 'total',
            list: 'items',
          },
          showActiveMsg: true,
          showResponseMsg: false,
        },
        round: true,
        showOverflow: true,
        size: 'small',
      } as VxeTableGridOptions,
    });

    // 表格配置项可以用 cellRender: { name: 'CellImage' },
    vxeUI.renderer.add('CellImage', {
      renderTableDefault(renderOpts, params) {
        const { props } = renderOpts;
        const { column, row } = params;
        const src = row[column.field];
        return h(ElImage, { src, previewSrcList: [src], ...props });
      },
    });

    // 表格配置项可以用 cellRender: { name: 'CellLink' },
    vxeUI.renderer.add('CellLink', {
      renderTableDefault(renderOpts) {
        const { props } = renderOpts;
        return h(
          ElButton,
          { size: 'small', link: true },
          { default: () => props?.text },
        );
      },
    });

    // 这里可以自行扩展 vxe-table 的全局配置，比如自定义格式化
    // vxeUI.formats.add
  },
  useVbenForm,
});

/**
 * vxe-table 的分页是「服务端分页」语义：
 *  - 表格端不做前端切片（visibleData = afterFullData），喂多少行就渲染多少行；
 *  - 分页器的 total 只在 proxy 模式下由内部 tablePage 提供。
 *
 * 而我们的表格页都是「一次拉全量 + 本地过滤」后 setGridOptions({ data })，
 * 于是分页器永远显示「共 0 条记录」——行在、总数错的假绿。
 *
 * 这里在适配层统一补上前端分页，保证所有表格页口径一致：
 *  1. 记住全量行；
 *  2. 按当前页切片后再喂给表格；
 *  3. 同步 pagerConfig.total / currentPage / pageSize；
 *  4. 监听 gridEvents.pageChange，翻页或改每页条数时重新切片。
 */
function createClientPager(initialPageSize: number) {
  let fullRows: any[] = [];
  let currentPage = 1;
  let pageSize = initialPageSize;
  let applying = false;
  let prevFirstKey = '';
  let prevLength = 0;

  const maxPage = () => Math.max(Math.ceil(fullRows.length / pageSize), 1);

  const sliceRows = () => {
    const start = (currentPage - 1) * pageSize;
    return fullRows.slice(start, start + pageSize);
  };

  const rowKey = (row: any) =>
    row?.uid ??
    row?.id ??
    row?.name ??
    row?.metadata?.uid ??
    row?.metadata?.name ??
    '';

  return {
    get applying() {
      return applying;
    },
    get currentPage() {
      return currentPage;
    },
    get pageSize() {
      return pageSize;
    },
    get total() {
      return fullRows.length;
    },
    beginApply() {
      applying = true;
    },
    endApply() {
      applying = false;
    },
    /** 页面重新喂数据：整份替换，并按「是否换了数据集」决定是否回到第一页 */
    setRows(rows: any[], nextPageSize?: number) {
      const list = Array.isArray(rows) ? rows : [];
      if (nextPageSize && nextPageSize > 0) {
        pageSize = nextPageSize;
      }
      const firstKey = list.length > 0 ? String(rowKey(list[0])) : '';
      // 首行变了 / 行数变少 ⇒ 换了数据集 ⇒ 回到第一页；
      // 仅追加（首行不变、行数变多）⇒ 保留当前页，避免打断流式事件。
      const changed = firstKey !== prevFirstKey || list.length < prevLength;
      prevFirstKey = firstKey;
      prevLength = list.length;
      fullRows = list;
      if (changed) {
        currentPage = 1;
      }
      if (currentPage > maxPage()) {
        currentPage = maxPage();
      }
    },
    /** 分页器翻页 / 改每页条数 */
    turnTo(nextPage: number, nextPageSize?: number) {
      if (nextPageSize && nextPageSize > 0) {
        pageSize = nextPageSize;
      }
      currentPage = Math.max(Number(nextPage) || 1, 1);
      if (currentPage > maxPage()) {
        currentPage = maxPage();
      }
    },
    currentRows: sliceRows,
  };
}

export const useVbenVxeGrid = <T extends Record<string, any>>(
  ...rest: Parameters<typeof useGrid<T, ComponentType, ComponentPropsMap>>
) => {
  const options = rest[0] as Record<string, any> | undefined;
  const pager = createClientPager(
    Number(options?.gridOptions?.pagerConfig?.pageSize ?? 20) || 20,
  );

  let applyOptions: (opts: any) => void = () => {};

  const userEvents = (options?.gridEvents ?? {}) as Record<string, any>;
  const userPageChange = userEvents.pageChange;
  /**
   * 页面自己接管 pageChange ⇒ 服务端分页（数据就是当前页，total 由页面给），
   * 适配层不再做客户端切片；否则走客户端分页。
   */
  const serverSide = typeof userPageChange === 'function';

  const onPageChange = (params: any) => {
    if (serverSide) {
      userPageChange(params);
      return;
    }
    if (!pager.applying) {
      pager.turnTo(
        Number(params?.currentPage ?? pager.currentPage),
        Number(params?.pageSize ?? pager.pageSize),
      );
      pager.beginApply();
      try {
        applyOptions({
          data: pager.currentRows(),
          pagerConfig: {
            currentPage: pager.currentPage,
            pageSize: pager.pageSize,
            total: pager.total,
          },
        });
      } finally {
        pager.endApply();
      }
    }
    userPageChange?.(params);
  };

  if (options) {
    // `kb-grid-fill`：让表格容器在 flex 列里占满剩余高度
    // （否则 `height:'auto'` 没有确定高度参照，表体会塌缩成 minHeight=180、只露 2 行）
    const userClass = typeof options.class === 'string' ? options.class : '';
    rest[0] = {
      ...options,
      class: [userClass, 'kb-grid-fill'].filter(Boolean).join(' '),
      gridEvents: { ...userEvents, pageChange: onPageChange },
    };
  }

  const [Grid, gridApi] = useGrid<T, ComponentType, ComponentPropsMap>(...rest);

  const rawSetGridOptions = gridApi.setGridOptions.bind(gridApi);
  applyOptions = rawSetGridOptions;

  gridApi.setGridOptions = ((opts: any) => {
    if (opts && Array.isArray(opts.data)) {
      if (serverSide) {
        rawSetGridOptions({
          ...opts,
          pagerConfig: {
            ...opts.pagerConfig,
            total: opts.pagerConfig?.total ?? opts.data.length,
          },
        });
        return;
      }
      pager.setRows(
        opts.data,
        Number(opts.pagerConfig?.pageSize ?? pager.pageSize),
      );
      rawSetGridOptions({
        ...opts,
        data: pager.currentRows(),
        pagerConfig: {
          ...opts.pagerConfig,
          currentPage: pager.currentPage,
          pageSize: pager.pageSize,
          total: pager.total,
        },
      });
      return;
    }
    rawSetGridOptions(opts);
  }) as typeof gridApi.setGridOptions;

  return [Grid, gridApi] as const;
};

export type * from '@kubuddy/plugins/vxe-table';
