<script lang="ts" setup>
/**
 * 500 页 —— 对齐原版 Kuboard v4.3.7.1（与 403/404 同款版式）。
 *
 * 上游真相源（产物反查，`frontend/dist/assets/js/500-CAkCTbxj.js`）：
 *
 *   ```
 *   <div class="not-container">
 *     <img src="/assets/png/500-Dicp6Hxb.png" class="not-img" alt="500">   // 422x193
 *     <div class="not-detail">                                            // flex column
 *       <h2>500</h2>                                                      // 60px/700 rgb(31,35,41)
 *       <h4>抱歉，您的网络不见了~🤦‍♂️🤦‍♀️</h4>                    // 20px/400 rgb(75,85,99)
 *       <button class="el-button el-button--primary">返回上一页</button>   // router.back()
 *     </div>
 *   </div>
 *   ```
 *
 * 规格来源 CSS：`frontend/dist/assets/css/500-D7cZAexF.css`
 *   .not-container{display:flex;align-items:center;justify-content:center;width:100%;height:100%}
 *   .not-container .not-img{margin-right:120px}
 *   .not-container .not-detail{display:flex;flex-direction:column}
 *   h2{font-size:var(--kb-font-size-display);color:var(--el-text-color-primary)}
 *   h4{margin:30px 0 20px;font-size:var(--kb-font-size-2xl);font-weight:400;color:var(--el-text-color-regular)}
 *   .el-button{width:100px}
 *
 * ⚠️ 原版 500 页的按钮同样是「返回上一页」（router.back），**不是**「刷新」——
 *    此前复刻用 vben 内置 <Fallback status="500">，按钮是「刷新」且没有插图，
 *    与原版两处都不一致（对拍差异表 /500 行：onlyOrig=["返回上一页"] onlyMine=["刷新"]）。
 *
 * 插图取原版 `/assets/png/500-Dicp6Hxb.png`（422x193，
 * sha256 1a6c7c8f…），已逐字节放入 public/assets/png/500.png。
 */
import { useRouter } from 'vue-router';

defineOptions({ name: 'FallbackInternalError' });

const router = useRouter();

/** 原版按钮行为：返回上一页（history.back）。 */
function goBack() {
  router.back();
}
</script>

<template>
  <div class="not-container">
    <img alt="500" class="not-img" src="/assets/png/500.png" />
    <div class="not-detail">
      <h2>500</h2>
      <h4>抱歉，您的网络不见了~🤦‍♂️🤦‍♀️</h4>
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
  /* 原版实测：422x193，右侧留白 120px。 */
  width: 422px;
  height: 193px;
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

/* 原版按钮实测 100x32、padding 8px 15px、圆角 8px。 */
.not-detail :deep(.el-button) {
  align-self: flex-start;
  width: 100px;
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
