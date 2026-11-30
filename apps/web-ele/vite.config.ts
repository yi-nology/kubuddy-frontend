import process from 'node:process';

import { defineConfig } from '@kubuddy/vite-config';

import ElementPlus from 'unplugin-element-plus/vite';

/**
 * 开发态后端地址。
 * 默认指向本机复刻后端（19090）；用 KB_API_TARGET 可覆盖。
 */
const API_TARGET = process.env.KB_API_TARGET || 'http://127.0.0.1:19090';
/**
 * 流式服务（exec 终端 / Pod 日志）端口：后端独立的标准库 http.Server，
 * 不在 Hertz 主端口上（biz/service/execws_server.go / logstream_server.go）。
 */
const STREAM_TARGET = process.env.KB_STREAM_TARGET || 'http://127.0.0.1:19095';

export default defineConfig(async () => {
  return {
    application: {},
    vite: {
      plugins: [
        ElementPlus({
          format: 'esm',
        }),
      ],
      server: {
        proxy: {
          '/api': { changeOrigin: true, target: API_TARGET, ws: true },
          '/k8s-api': { changeOrigin: true, target: API_TARGET, ws: true },
          '/k8s-proxy': { changeOrigin: true, target: API_TARGET, ws: true },
          // ⚠️ /k8s-ws（exec 终端 / logstream）不在 Hertz 主端口上，
          // 而是后端**独立的标准库服务 :19095** ⇒ dev 代理必须指向 19095。
          '/k8s-ws': { changeOrigin: true, target: STREAM_TARGET, ws: true },
          '/mcp': { changeOrigin: true, target: API_TARGET, ws: true },
        },
      },
    },
  };
});
