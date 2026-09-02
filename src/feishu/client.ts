import type { FeishuConfig } from "../config/feishu.js";

export class FeishuClient {
  private token?: { value: string; expiresAt: number };

  constructor(
    private readonly config: FeishuConfig,
    private readonly fetcher: typeof fetch = fetch
  ) {}

  async getTenantToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expiresAt) {
      return this.token.value;
    }
    const response = await this.fetcher(
      "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
      {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          app_id: this.config.appId,
          app_secret: this.config.appSecret
        })
      }
    );
    const body = (await response.json()) as {
      code: number;
      msg?: string;
      tenant_access_token?: string;
      expire?: number;
    };
    if (
      !response.ok ||
      body.code !== 0 ||
      !body.tenant_access_token ||
      !body.expire
    ) {
      throw new Error(`Feishu token request failed: ${body.msg ?? response.status}`);
    }
    this.token = {
      value: body.tenant_access_token,
      expiresAt: Date.now() + (body.expire - 60) * 1000
    };
    return this.token.value;
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await this.getTenantToken();
    const response = await this.fetcher(
      `https://open.feishu.cn/open-apis${path}`,
      {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(30_000),
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          ...init.headers
        }
      }
    );
    const body = (await response.json()) as {
      code: number;
      msg?: string;
      data?: T;
    };
    if (!response.ok || body.code !== 0 || body.data === undefined) {
      throw new Error(`Feishu API failed: ${body.msg ?? response.status}`);
    }
    return body.data;
  }
}
