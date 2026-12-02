import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig({
  // 缓存可选：接 R2 incremental cache 需先建 R2 桶并回填
  // NEXT_INC_CACHE_R2_BUCKET 绑定，不配也能跑。
  // 见 https://opennext.js.org/cloudflare/caching
});
