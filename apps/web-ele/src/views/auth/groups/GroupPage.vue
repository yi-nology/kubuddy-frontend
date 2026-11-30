<script setup lang="ts">
/**
 * 用户组详情（对应原版 auth/groups/GroupPage，路由 /auth/groups/:uid）。
 *
 * 原版版式：页头「选择自动刷新频率」；用户组详情（编号 / 名称 / 描述 / 状态 / 更新时间）；
 * 「关联用户」表；「用户组角色绑定」表（作用域类型 / 关联集群 / 关联名称空间 / 绑定时间）
 * ＋ 新增用户组角色绑定 / 批量删除用户组角色绑定；「拥有权限」表。
 */
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import {
  bindGroupRole,
  bindUserGroup,
  getGroupAccessRules,
  getUserGroup,
  listGroupRoleBindings,
  listRoles,
  listUserGroupBindings,
  listUserGroups,
  unbindGroupRole,
  unbindUserGroup,
} from '#/api/core/auth';

defineOptions({ name: 'AuthGroupPage' });

const route = useRoute();

const REFRESH_OPTIONS = [
  '1 分钟内，每 2 秒刷新',
  '3 分钟内，每 2 秒刷新',
  '5 分钟内，每 3 秒刷新',
  '10 分钟内，每 5 秒刷新',
  '10 分钟内，每 10 秒刷新',
];

const uid = computed(() => String(route.params.uid ?? ''));
const loading = ref(false);
const group = ref<any>(null);
const members = ref<any[]>([]);
const roleBindings = ref<any[]>([]);
const accessRules = ref<any[]>([]);
const userOptions = ref<any[]>([]);
const roleOptions = ref<any[]>([]);
const bindUserOpen = ref(false);
const bindUserId = ref('');
const bindRoleOpen = ref(false);
const bindRoleId = ref('');

function dash(v: any): string {
  return v === undefined || v === null || v === '' ? '--' : String(v);
}

function scopeText(s?: string): string {
  if (s === 'kuboard') return 'KuBuddy';
  if (s === 'cluster') return '集群';
  if (s === 'namespace') return '名称空间';
  return s ?? '--';
}

async function load() {
  loading.value = true;
  try {
    const [detail, memberBinds, roleBinds, rules, users, roles]: any[] =
      await Promise.all([
        getUserGroup(uid.value),
        listUserGroupBindings({
          groupId: uid.value,
          pageNum: 1,
          pageSize: 100,
        }),
        listGroupRoleBindings({
          groupId: uid.value,
          pageNum: 1,
          pageSize: 100,
        }),
        getGroupAccessRules(uid.value),
        listUserGroups({ pageNum: 1, pageSize: 100 }),
        listRoles({ pageNum: 1, pageSize: 100 }),
      ]);
    group.value = detail ?? null;
    members.value = memberBinds?.list ?? [];
    roleBindings.value = roleBinds?.list ?? [];
    accessRules.value = rules ?? [];
    userOptions.value = users?.list ?? [];
    roleOptions.value = roles?.list ?? [];
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载失败');
  } finally {
    loading.value = false;
  }
}

function openBindUser() {
  bindUserId.value = '';
  bindUserOpen.value = true;
}

async function onBindUser() {
  if (!bindUserId.value) {
    ElMessage.warning('请选择用户');
    return;
  }
  await bindUserGroup({
    kbGroupId: uid.value,
    kbUserId: bindUserId.value,
    kbUserSource: 'dao',
  });
  ElMessage.success('新增用户用户组绑定成功');
  bindUserOpen.value = false;
  load();
}

function openBindRole() {
  bindRoleId.value = '';
  bindRoleOpen.value = true;
}

async function onBindRole() {
  if (!bindRoleId.value) {
    ElMessage.warning('请选择角色');
    return;
  }
  await bindGroupRole({ kbGroupId: uid.value, kbRoleId: bindRoleId.value });
  ElMessage.success('新增用户组角色绑定成功');
  bindRoleOpen.value = false;
  load();
}

async function removeBinding(
  ids: string[],
  label: string,
  remove: (ids: string[]) => Promise<any>,
) {
  if (ids.length === 0) {
    ElMessage.warning(`请先选择要删除的${label}`);
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确认删除选中的 ${ids.length} 条${label}吗？`,
      '确认',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await remove(ids);
  ElMessage.success('删除成功');
  load();
}

onMounted(load);
</script>

<template>
  <div class="detail-page" v-loading="loading">
    <div class="page-actions">
      <el-select
        class="refresh-select"
        placeholder="选择自动刷新频率"
        size="small"
      >
        <el-option
          v-for="opt in REFRESH_OPTIONS"
          :key="opt"
          :label="opt"
          :value="opt"
        />
      </el-select>
    </div>

    <el-card class="block">
      <template #header>用户组详情</template>
      <el-descriptions :column="2" border size="small">
        <el-descriptions-item label="编号">
          {{ dash(group?.metadata?.uid) }}
        </el-descriptions-item>
        <el-descriptions-item label="名称">
          {{ dash(group?.metadata?.name) }}
        </el-descriptions-item>
        <el-descriptions-item label="描述">
          {{ dash(group?.spec?.description) }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          {{ dash(group?.status?.status) }}
        </el-descriptions-item>
        <el-descriptions-item label="更新时间">
          {{ dash(group?.metadata?.updateTime) }}
        </el-descriptions-item>
        <el-descriptions-item label="创建时间">
          {{ dash(group?.metadata?.createTime) }}
        </el-descriptions-item>
      </el-descriptions>
    </el-card>

    <el-card class="block">
      <template #header>
        <div class="block-head">
          <span>关联用户</span>
          <span>
            <el-button size="small" type="primary" @click="openBindUser">
              新增用户用户组绑定
            </el-button>
            <el-button
              size="small"
              type="danger"
              @click="
                removeBinding(
                  members.map((m) => m.id),
                  '用户用户组绑定',
                  unbindUserGroup,
                )
              "
            >
              批量删除用户用户组绑定
            </el-button>
          </span>
        </div>
      </template>
      <el-table :data="members" size="small">
        <el-table-column label="编号" prop="id" width="140" />
        <el-table-column label="用户名" prop="username" width="180" />
        <el-table-column label="姓名" prop="userFullName" width="160" />
        <el-table-column label="用户状态" prop="userStatus" width="120" />
        <el-table-column label="更新时间" prop="updateTime" width="200" />
        <el-table-column label="操作" width="100">
          <template #default="{ row }">
            <span
              class="link danger"
              @click="
                removeBinding([row.id], '用户用户组绑定', unbindUserGroup)
              "
            >
              删除
            </span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card class="block">
      <template #header>
        <div class="block-head">
          <span>用户组角色绑定</span>
          <span>
            <el-button size="small" type="primary" @click="openBindRole">
              新增用户组角色绑定
            </el-button>
            <el-button
              size="small"
              type="danger"
              @click="
                removeBinding(
                  roleBindings.map((b) => b.id),
                  '用户组角色绑定',
                  unbindGroupRole,
                )
              "
            >
              批量删除用户组角色绑定
            </el-button>
          </span>
        </div>
      </template>
      <el-table :data="roleBindings" size="small">
        <el-table-column label="编号" prop="id" width="140" />
        <el-table-column label="作用域类型" width="130">
          <template #default="{ row }">
            {{ scopeText(row?.scopeType) }}
          </template>
        </el-table-column>
        <el-table-column label="关联集群" prop="scopeClusterName" width="170" />
        <el-table-column
          label="关联名称空间"
          prop="scopeNamespace"
          width="170"
        />
        <el-table-column label="角色名称" prop="roleName" width="200" />
        <el-table-column label="绑定时间" prop="createTime" width="200" />
        <el-table-column label="操作" width="100">
          <template #default="{ row }">
            <span
              class="link danger"
              @click="
                removeBinding([row.id], '用户组角色绑定', unbindGroupRole)
              "
            >
              删除
            </span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card class="block">
      <template #header>拥有权限</template>
      <el-table :data="accessRules" size="small">
        <el-table-column label="作用域类型" width="130">
          <template #default="{ row }">
            {{ scopeText(row?.scopeType) }}
          </template>
        </el-table-column>
        <el-table-column label="关联集群" prop="scopeClusterName" width="160" />
        <el-table-column
          label="关联名称空间"
          prop="scopeNamespace"
          width="160"
        />
        <el-table-column label="来源角色" width="220">
          <template #default="{ row }">
            {{ (row?.derivedFromRole ?? []).join('、') || '--' }}
          </template>
        </el-table-column>
        <el-table-column label="权限规则" min-width="260">
          <template #default="{ row }">
            {{
              (row?.rules ?? []).map((r: any) => r.resource).join('、') || '--'
            }}
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog v-model="bindUserOpen" title="新增用户用户组绑定">
      <el-form label-width="90px">
        <el-form-item label="用户">
          <el-select
            v-model="bindUserId"
            class="w-320"
            placeholder="请选择用户"
          >
            <el-option
              v-for="g in userOptions"
              :key="g?.metadata?.uid"
              :label="g?.metadata?.name"
              :value="g?.metadata?.uid"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="bindUserOpen = false">取消</el-button>
        <el-button type="primary" @click="onBindUser">确定</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="bindRoleOpen" title="新增用户组角色绑定">
      <el-form label-width="90px">
        <el-form-item label="角色">
          <el-select
            v-model="bindRoleId"
            class="w-320"
            placeholder="请选择角色"
          >
            <el-option
              v-for="r in roleOptions"
              :key="r?.metadata?.uid"
              :label="r?.metadata?.name"
              :value="r?.metadata?.uid"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="bindRoleOpen = false">取消</el-button>
        <el-button type="primary" @click="onBindRole">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped lang="scss">
.detail-page {
  padding: 12px;
}

.page-actions {
  display: flex;
  gap: 10px;
  margin-bottom: 12px;
}

.refresh-select {
  width: 200px;
}

.block {
  margin-bottom: 12px;
}

.block-head {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.link {
  color: var(--el-color-primary);
  cursor: pointer;

  &.danger {
    color: var(--el-color-danger);
  }
}

.w-320 {
  width: 320px;
}
</style>
