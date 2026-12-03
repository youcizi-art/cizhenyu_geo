/**
 * 轻量级定时监测与发布后 7 天自动复测调度器
 * 在常驻进程内每 15 分钟唤醒检查一次：
 * 1) 配置了 scheduleHours > 0 且距上次运行已满周期的项目；
 * 2) 已发布至 CMS 且到达 recheckDueAt 复测时间的文章关联提问。
 */
import {
  listDueRecheckDrafts,
  listScheduledProfiles,
  saveProjectProfile,
  upsertContentDraft,
} from './db.mjs';
import { executeVisibilityRun } from './visibility-runner.mjs';

let timerHandle = null;
let runningTick = false;

async function runSchedulerTick() {
  if (runningTick) return;
  runningTick = true;
  try {
    const now = Date.now();
    // 1. 周期性项目全量可见性巡检
    const profiles = listScheduledProfiles();
    for (const p of profiles) {
      const intervalMs = Number(p.scheduleHours || 0) * 3600 * 1000;
      if (intervalMs <= 0) continue;
      const lastTs = p.lastScheduledAt ? Date.parse(p.lastScheduledAt) : 0;
      if (!lastTs || now - lastTs >= intervalMs) {
        try {
          await executeVisibilityRun(p.projectId, { triggerType: 'scheduled' });
          saveProjectProfile(p.projectId, { lastScheduledAt: new Date(now).toISOString() });
        } catch {
          // 单个项目巡检异常不影响其余项目
        }
      }
    }

    // 2. 发布满 7 天的内容定向复测
    const dueDrafts = listDueRecheckDrafts(new Date(now).toISOString());
    for (const d of dueDrafts) {
      try {
        if (d.promptId) {
          await executeVisibilityRun(d.projectId, {
            triggerType: 'post_publish_recheck',
            promptIds: [d.promptId],
          });
        }
        upsertContentDraft({ ...d, recheckDueAt: '' });
      } catch {
        // ignore
      }
    }
  } finally {
    runningTick = false;
  }
}

export function startBackgroundScheduler() {
  if (timerHandle) return;
  timerHandle = setInterval(runSchedulerTick, 15 * 60 * 1000);
  if (typeof timerHandle.unref === 'function') {
    timerHandle.unref();
  }
}

export function stopBackgroundScheduler() {
  if (timerHandle) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}
