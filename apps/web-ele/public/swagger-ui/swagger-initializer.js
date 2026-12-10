/**
 * Swagger UI 初始化 —— 由 /v3/api-docs/swagger-config 驱动。
 *
 * 口径：原版（Java springdoc）在同一位置提供
 *   /swagger-ui/index.html          本文件所在页
 *   /v3/api-docs/swagger-config     分组配置（urls: cd/auth/login/config/cluster）
 *   /v3/api-docs                    合并后的 OpenAPI 3.1 文档
 * 复刻端这三个端点由 Go 侧生成（见 biz/service/swagger.go），静态资源随前端 public 打包，
 * 不依赖外网（43 集群内无外网，swagger-ui 的 CDN 形态在本环境不可用）。
 */
window.onload = function () {
  window.ui = SwaggerUIBundle({
    url: '/v3/api-docs/swagger-config',
    dom_id: '#swagger-ui',
    deepLinking: true,
    presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
    plugins: [SwaggerUIBundle.plugins.DownloadUrl],
    layout: 'StandaloneLayout',
    validatorUrl: '',
  });
};
