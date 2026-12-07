/**
 * 按项目隔离目录扫描的后台定时复测调度器
 * 定期检查 home/projects/* 中开启了周期监测的项目，以及发布满 7 天到期复测的内容草稿。
 */
import { getProjectProfile, saveProjectProfile } from '../core/db-queries.mjs';
import { listDueRecheckDrafts, upsertContentDraft } from '../core/db-records.mjs';
import { listLocalProjectIds } from '../core/paths.mjs';
import { executeMonitorRun } from '../modules/monitor-engine.mjs';

let timerHandle = null;
let ticking = false;

async function tickOnce() {
  if (ticking) return;
  ticking = true;
  try {
    const nowMs = Date.now();
    const projectIds = listLocalProjectIds();

    for (const pid of projectIds) {
      try {
        const profile = getProjectProfile(pid);
        if (profile.scheduleHours > 0) {
          const lastMs = profile.lastScheduledAt ? Date.parse(profile.lastScheduledAt) : 0;
          if (!lastMs || nowMs - lastMs >= profile.scheduleHours * 3600 * 1000) {
            await executeMonitorRun(pid, { triggerType: 'scheduled', skipRecentDays: 1 });
            saveProjectProfile(pid, { lastScheduledAt: new Date().toISOString() });
          }
        }

        const dueDrafts = listDueRecheckDrafts(pid);
        for (const d of dueDrafts.slice(0, 3)) {
          if (d.promptId) {
            await executeMonitorRun(pid, { triggerType: 'post_publish_recheck', promptIds: [d.promptId] });
          }
          upsertContentDraft(pid, { ...d, recheckDueAt: '' });
        }
      } catch {
        // 单项目定时异常不影响其他项目
      }
    }
  } finally {
    ticking = false;
  }
}

export function startBackgroundScheduler() {
  if (timerHandle) return;
  timerHandle = setInterval(() => void tickOnce(), 5 * 60 * 1000);
  timerHandle.unref?.();
}

export function stopBackgroundScheduler() {
  if (timerHandle) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}
