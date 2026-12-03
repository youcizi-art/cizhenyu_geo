import type { ModelJob, ProbeEndpointInfo, ProjectSummary } from '../types/geo';

interface TopHeaderBarProps {
  projects: ProjectSummary[];
  selectedProjectId: string;
  bridgeConnected: boolean;
  probeEndpoints: ProbeEndpointInfo[];
  runningJobs: ModelJob[];
  busyAction: string;
  onSwitchProject: (projectId: string) => void;
  onRefresh: () => void;
  onCancelJob: (jobId: string, bizRunId: string) => void;
}

/**
 * 工作台顶部全局状态栏：支持切换运营项目、查看双模探测通道连接状态及管理后台随包模型任务
 */
export function TopHeaderBar({
  projects,
  selectedProjectId,
  bridgeConnected,
  probeEndpoints,
  runningJobs,
  busyAction,
  onSwitchProject,
  onRefresh,
  onCancelJob,
}: TopHeaderBarProps) {
  return (
    <>
      <header className="geo-topbar">
        <div className="geo-brand">
          <span className="geo-brand-badge">GEO WORKBENCH</span>
          <h1 className="geo-brand-title">外贸独立站 GEO 自动优化平台</h1>
        </div>

        <div className="geo-topbar-controls">
          <span
            className={`geo-pill ${bridgeConnected ? 'ok' : 'warn'}`}
            title={bridgeConnected ? '已连接磁帧鱼本机能力桥 (:13991)' : '能力桥离线，当前运行在本地独立模式'}
          >
            {bridgeConnected ? '● 能力桥已就绪' : '○ 单机离线模式'}
          </span>

          <span
            className={`geo-pill ${probeEndpoints.length > 0 ? 'info' : 'warn'}`}
            title={
              probeEndpoints.length > 0
                ? probeEndpoints.map((e) => `${e.engineLabel}(${e.source})`).join(', ')
                : '未配置外部网关时自动使用 DataForSEO / 基线诊断'
            }
          >
            问答引擎：{probeEndpoints.length > 0 ? `${probeEndpoints.length} 路激活` : '搜索信源模式'}
          </span>

          <select
            className="geo-project-select"
            value={selectedProjectId}
            onChange={(e) => onSwitchProject(e.target.value)}
            aria-label="选择运营项目"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                项目：{p.name || p.id}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="geo-btn sm"
            onClick={onRefresh}
            disabled={Boolean(busyAction)}
          >
            刷新快照
          </button>
        </div>
      </header>

      {runningJobs.map((job) => (
        <div key={job.id} className="geo-job-banner">
          <span>⏳ 随包业务模型运行中：{job.message}</span>
          <button
            type="button"
            className="geo-btn sm"
            onClick={() => onCancelJob(job.id, job.bizRunId)}
          >
            取消任务
          </button>
        </div>
      ))}
    </>
  );
}
