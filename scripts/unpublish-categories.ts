/**
 * 一次性运维脚本：把指定分类 Unpublish（published 转回 draft，文档保留）。
 * 等价于 Sanity Studio 的 Unpublish 按钮：确保 drafts.<id> 副本存在后删除 published 文档。
 * 用法：node --use-env-proxy ./node_modules/.bin/../tsx/dist/cli.mjs scripts/unpublish-categories.ts
 * 历史背景：2027-01-01 SEO 排期 01-02 下架 2 个 0 工具分类（排期文件 31 号），文档保留待后续放出。
 */
import "dotenv/config";
import { createClient } from "@sanity/client";

const client = createClient({
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET,
  apiVersion: "2024-08-01",
  useCdn: false,
  token: process.env.SANITY_API_TOKEN,
});

const slugs = ["ai-creative-suite", "ai-voice-cloning"];

async function main() {
  for (const slug of slugs) {
    const docs = await client.fetch<
      Array<{
        _id: string;
        _type: string;
        _rev?: string;
        _updatedAt?: string;
        name?: string;
        slug?: { current: string };
        description?: unknown;
        group?: unknown;
        whatIs?: unknown;
        whatDoes?: unknown;
        whoUses?: unknown;
        howItWorks?: unknown;
        faqs?: unknown;
        priority?: unknown;
      }>
    >(
      `*[_type == "category" && slug.current == $slug]{ _id, _type, name, slug, description, group, whatIs, whatDoes, whoUses, howItWorks, faqs, priority }`,
      { slug },
    );
    const published = docs.find((d) => !d._id.startsWith("drafts."));
    const draft = docs.find((d) => d._id.startsWith("drafts."));
    console.log(
      `[${slug}] published: ${published?._id ?? "无"} | draft: ${draft?._id ?? "无"} | type: ${published?._type ?? "?"} | name: ${published?.name ?? draft?.name ?? "?"}`,
    );

    if (!published) {
      console.log(`[${slug}] 已是草稿态，无需操作`);
      continue;
    }
    if (!draft) {
      const { _rev, _updatedAt, ...rest } = published;
      await client.create({ ...rest, _id: `drafts.${published._id}` });
      console.log(`[${slug}] draft 副本已创建: drafts.${published._id}`);
    }
    await client.delete(published._id);
    console.log(`[${slug}] published 已删除，退回草稿完成`);
  }
  console.log("DONE");
}

main().catch((err) => {
  console.error("FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
