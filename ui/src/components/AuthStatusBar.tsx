import { openCfAuthApi, openCmsApi, openCrmApi } from '../api/geoApi';
import type { DeployBridgeContext } from '../types/geo';

interface AuthStatusBarProps {
  context?: DeployBridgeContext | null;
  bridgeConnected: boolean;
  probeReady: boolean;
  onOpened?: () => void;
  onError?: (message: string) => void;
}

/**
 * 工作台通用鉴权状态条：点击打开 Deploy CMS/CRM WebView 或 CF 授权弹窗。
 */
export function AuthStatusBar({
  context,
  bridgeConnected,
  probeReady,
  onOpened,
  onError,
}: AuthStatusBarProps) {
  const cmsOk = Boolean(context?.cms?.loggedIn);
  const crmOk = Boolean(context?.crm?.loggedIn);
  const cfOk = Boolean(context?.cf?.authorized);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      onOpened?.();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : `${label}失败`);
    }
  };

  return (
    <div className="gf-row">
      <span className={`gf-pill ${bridgeConnected ? 'ok' : 'danger'}`}>
        {bridgeConnected ? '已连接磁帧鱼客户端' : '未连接磁帧鱼客户端'}
      </span>
      <button
        type="button"
        className={`gf-pill ${cmsOk ? 'ok' : 'neutral'}`}
        style={{ cursor: 'pointer', border: 'none' }}
        title={cmsOk ? '打开 CMS 管理' : '打开 CMS 登录'}
        onClick={() =>
          void run('打开 CMS', () => openCmsApi(context?.cms?.origin || undefined))
        }
      >
        {cmsOk ? 'CMS 已登录' : 'CMS 未登录'}
      </button>
      <button
        type="button"
        className={`gf-pill ${crmOk ? 'ok' : 'neutral'}`}
        style={{ cursor: 'pointer', border: 'none' }}
        title={crmOk ? '打开 CRM 管理' : '打开 CRM 登录'}
        onClick={() =>
          void run('打开 CRM', () =>
            openCrmApi({ origin: context?.crm?.origin || undefined }),
          )
        }
      >
        {crmOk ? 'CRM 已登录' : 'CRM 未登录'}
      </button>
      <button
        type="button"
        className={`gf-pill ${cfOk ? 'ok' : 'neutral'}`}
        style={{ cursor: 'pointer', border: 'none' }}
        title="打开 Cloudflare 授权"
        onClick={() =>
          void run('打开 CF 授权', () =>
            openCfAuthApi(cfOk ? '工作台请求修改 Cloudflare 授权' : '工作台请求 Cloudflare 授权'),
          )
        }
      >
        {cfOk ? 'CF 已授权' : 'CF 未授权'}
      </button>
      <span className="gf-pill info">AI 检测通道：{probeReady ? '已就绪' : '搜索模式'}</span>
    </div>
  );
}
