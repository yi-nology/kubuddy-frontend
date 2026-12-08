<script lang="ts" setup>
/**
 * 403 页 —— 对齐原版 Kuboard v4.3.7.1（43 环境实测，2026-12-08）。
 *
 * 原版 DOM：插图（舱门 300x360，`/assets/png/403-*.png`）+ 「403」+「抱歉，您无权访问该页面~🙅‍♂️🙅‍♀️」
 * + 主按钮「返回上一页」（history.back）。文案逐字含 🙅‍♂️🙅‍♀️（不是 404 页的 🤷）。
 *
 * 修的是 ISSUE-133：此前用 vben 内置 <Fallback status="403">，文案是「哎呀！/ 返回首页」，
 * 与原版两处都不一致，且「返回首页」把用户送到了首页而不是来路。
 */
import { useRouter } from 'vue-router';

defineOptions({ name: 'FallbackForbidden' });

const router = useRouter();

/** 原版按钮行为：返回上一页（history.back）。 */
function goBack() {
  router.back();
}
</script>

<template>
  <div class="not-container">
    <img alt="403" class="not-img" src="/assets/png/403.png" />
    <div class="not-detail">
      <h2>403</h2>
      <h4>抱歉，您无权访问该页面~🙅‍♂️🙅‍♀️</h4>
      <el-button type="primary" @click="goBack">返回上一页</el-button>
    </div>
  </div>
</template>

<style scoped>
/* 原版容器实测 520x367 居中（1440x900 视口）。 */
.not-container {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100vh;
}

.not-img {
  /* 原版实测：300x360，x=370 ⇒ 右侧留白 120px（正文从 790 开始）。 */
  width: 300px;
  height: 360px;
  margin-right: 120px;
}

.not-detail {
  display: flex;
  flex-direction: column;
}

.not-detail h2 {
  margin: 0;
  font-size: 60px;
  font-weight: 700;
  line-height: normal;
  color: rgb(31 35 41);
}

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
  color: rgb(75 85 99);
}
</style>
