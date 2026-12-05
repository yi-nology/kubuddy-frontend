<script lang="ts" setup>
/**
 * 404 页 —— 与原版 Kuboard v4.3.7.1 逐字对齐。
 *
 * 上游真相源（实测 DOM + 计算样式，viewport 1600x757）：
 *
 *   ```
 *   <div class="not-container">
 *     <img src="/assets/png/404-D1SY6nEk.png" class="not-img" alt="404">   // 423x341, margin-right 120px
 *     <div class="not-detail">                                            // flex column
 *       <h2>404</h2>                                                      // 60px/700 rgb(31,35,41)
 *       <h4>抱歉，您访问的页面不存在~🤷‍♂️🤷‍♀️</h4>                    // 20px/400 rgb(75,85,99), margin 30px 0 20px
 *       <button class="el-button el-button--primary">返回上一页</button>   // 100x32, radius 8px, 14px/500
 *     </div>
 *   </div>
 *   ```
 *
 *   - .not-container：占满视口（1600x757 = 视口），display:flex / row / center / center
 *   - 插图取原版 /assets/png/404-D1SY6nEk.png（423x341，sha256 dc770d8…），已放入 public/assets/png/404.png
 *
 * 与 vben 内置 Fallback 的差异（原版无这些）：无「哎呀！」标题、无「返回首页」、插图不是内置 svg。
 */
import { useRouter } from 'vue-router';

defineOptions({ name: 'FallbackNotFound' });

const router = useRouter();

/** 原版按钮行为：返回上一页（history.back）。 */
function goBack() {
  router.back();
}
</script>

<template>
  <div class="not-container">
    <img alt="404" class="not-img" src="/assets/png/404.png" />
    <div class="not-detail">
      <h2>404</h2>
      <h4>抱歉，您访问的页面不存在~🤷‍♂️🤷‍♀️</h4>
      <el-button type="primary" @click="goBack">返回上一页</el-button>
    </div>
  </div>
</template>

<style scoped>
.not-container {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100vh;
}

.not-img {
  width: 423px;
  height: 341px;
  margin-right: 120px;
}

/*
 * 原版：h2/h4 拉伸到整列宽（实测两者都是 266px），只有按钮按内容宽（100x32）。
 * ⇒ 容器保持默认 stretch，按钮单独 align-self: flex-start。
 */
.not-detail {
  display: flex;
  flex-direction: column;
}

.not-detail h2 {
  margin: 0;
  font-size: 60px;
  font-weight: 700;
  line-height: normal;
  color: rgb(31, 35, 41);
}

/* 原版按钮实测 100x32、padding 8px 15px、圆角 8px（vben 主题的按钮内边距更窄，这里按原版钉住）。 */
.not-detail :deep(.el-button) {
  align-self: flex-start;
  padding: 8px 15px;
  font-size: 14px;
  line-height: 14px;
  border-radius: 8px;
}

.not-detail h4 {
  margin: 30px 0 20px;
  font-size: 20px;
  font-weight: 400;
  line-height: normal;
  color: rgb(75, 85, 99);
}
</style>
