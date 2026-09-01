import { z } from "zod";

const schema = z.object({
  FEISHU_APP_ID: z.string().min(1),
  FEISHU_APP_SECRET: z.string().min(1),
  FEISHU_VERIFICATION_TOKEN: z.string().min(1),
  FEISHU_BASE_APP_TOKEN: z.string().min(1)
});

export type FeishuConfig = {
  appId: string;
  appSecret: string;
  verificationToken: string;
  baseAppToken: string;
};

export function parseFeishuConfig(
  env: Record<string, string | undefined>
): FeishuConfig {
  const value = schema.parse(env);
  return {
    appId: value.FEISHU_APP_ID,
    appSecret: value.FEISHU_APP_SECRET,
    verificationToken: value.FEISHU_VERIFICATION_TOKEN,
    baseAppToken: value.FEISHU_BASE_APP_TOKEN
  };
}
