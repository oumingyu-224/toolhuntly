import type {
  BlogCategoryListQueryForSitemapResult,
  BlogListQueryForSitemapResult,
  CategoryListQueryForSitemapResult,
  CollectionListQueryForSitemapResult,
  ItemListQueryForSitemapResult,
  PageListQueryForSitemapResult,
} from "@/sanity.types";
import { sanityFetch } from "@/sanity/lib/fetch";
import {
  blogCategoryListQueryForSitemap,
  blogListQueryForSitemap,
  categoryListQueryForSitemap,
  collectionListQueryForSitemap,
  groupListQueryForSitemap,
  itemListQueryForSitemap,
  pageListQueryForSitemap,
} from "@/sanity/lib/queries";
import collection from "@/sanity/schemas/documents/directory/collection";
import { siteConfig } from "@/config/site";
import type { MetadataRoute } from "next";

// 本地类型：groupListQueryForSitemap 为新增查询，sanity.types.ts 尚未生成对应 Result
type GroupListQueryForSitemapResult = Array<{
  _id: string;
  _updatedAt: string;
  slug: string | null;
  count?: number;
}>;

// 统一使用 www 主域，输出绝对 URL（协议要求）
const site_url = siteConfig.url;

/**
 * Google's limit is 50,000 URLs per sitemap
 *
 * https://nextjs.org/docs/app/api-reference/functions/generate-sitemaps
 * https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  console.log("sitemap start");

  const sitemapList: MetadataRoute.Sitemap = []; // final result

  // 静态路由（登录/注册页不收录）：
  // - privacy/terms：法律页 noindex，不入 sitemap
  // - zh-CN 仅保留非后台生成的 UI 页（首页、search、pricing）；
  //   tag/collection/blog/about 等后台内容页与英文重复，noindex 不入 sitemap
  const staticRoutes: { en: string; zh?: string; lastModified: Date }[] = [
    { en: "", zh: "zh-CN", lastModified: new Date() },
    { en: "search", zh: "zh-CN/search", lastModified: new Date() },
    { en: "category", lastModified: new Date() },
    { en: "group", lastModified: new Date() },
    { en: "tag", lastModified: new Date() },
    { en: "collection", lastModified: new Date() },
    { en: "blog", lastModified: new Date() },
    { en: "pricing", zh: "zh-CN/pricing", lastModified: new Date() },
    { en: "about", lastModified: new Date() },
  ];

  for (const route of staticRoutes) {
    const lastModified = new Date(route.lastModified).toISOString();
    sitemapList.push({
      url: route.en === "" ? `${site_url}/` : `${site_url}/${route.en}`,
      lastModified,
    });
    if (route.zh) {
      sitemapList.push({
        url: `${site_url}/${route.zh}`,
        lastModified,
      });
    }
  }

  const [
    itemListQueryResult,
    categoryListQueryResult,
    collectionListQueryResult,
    blogListQueryResult,
    blogCategoryListQueryResult,
    pageListQueryResult,
    groupListQueryResult,
  ] = await Promise.all([
    sanityFetch<ItemListQueryForSitemapResult>({
      query: itemListQueryForSitemap,
    }),
    sanityFetch<CategoryListQueryForSitemapResult>({
      query: categoryListQueryForSitemap,
    }),
    // tag 页整体 noindex，不再进入 sitemap（tagListQueryForSitemap 已移除）
    sanityFetch<CollectionListQueryForSitemapResult>({
      query: collectionListQueryForSitemap,
    }),
    sanityFetch<BlogListQueryForSitemapResult>({
      query: blogListQueryForSitemap,
    }),
    sanityFetch<BlogCategoryListQueryForSitemapResult>({
      query: blogCategoryListQueryForSitemap,
    }),
    sanityFetch<PageListQueryForSitemapResult>({
      query: pageListQueryForSitemap,
    }),
    sanityFetch<GroupListQueryForSitemapResult>({
      query: groupListQueryForSitemap,
    }),
  ]);

  console.log("sitemap, itemListQueryResult size:", itemListQueryResult.length);
  console.log(
    "sitemap, categoryListQueryResult size:",
    categoryListQueryResult.length,
  );
  console.log("sitemap, blogListQueryResult size:", blogListQueryResult.length);
  console.log(
    "sitemap, blogCategoryListQueryResult size:",
    blogCategoryListQueryResult.length,
  );
  console.log("sitemap, pageListQueryResult size:", pageListQueryResult.length);

  for (const item of itemListQueryResult) {
    if (item.slug) {
      const lastModified = new Date(item._updatedAt).toISOString();
      sitemapList.push(
        { url: `${site_url}/item/${item.slug}`, lastModified },
      );
    } else {
      console.warn(`sitemap, item slug invalid, id:${item._id}`);
    }
  }

  // 分页 URL（?page=N）不进 sitemap：列表页 canonical 已统一指向第一页，
  // 分页页是索引页，不用于排名（SEO 清理规范第 3 条）。

  for (const category of categoryListQueryResult) {
    if (category.slug) {
      const lastModified = new Date(category._updatedAt).toISOString();
      const routeUrl = `/category/${category.slug}`;
      sitemapList.push(
        { url: `${site_url}${routeUrl}`, lastModified },
      );
    } else {
      console.warn(`sitemap, category slug invalid, id:${category._id}`);
    }
  }

  for (const group of groupListQueryResult) {
    if (group.slug) {
      const lastModified = new Date(group._updatedAt).toISOString();
      const routeUrl = `/group/${group.slug}`;
      sitemapList.push(
        { url: `${site_url}${routeUrl}`, lastModified },
      );
    } else {
      console.warn(`sitemap, group slug invalid, id:${group._id}`);
    }
  }

  // tag 详情页整体 noindex（低质模板聚合页），不再进入 sitemap。

  for (const collection of collectionListQueryResult) {
    if (collection.slug) {
      const lastModified = new Date(collection._updatedAt).toISOString();
      const routeUrl = `/collection/${collection.slug}`;
      // 仅英文版；zh-CN 版与英文重复 noindex，分页不进 sitemap
      sitemapList.push(
        { url: `${site_url}${routeUrl}`, lastModified },
      );
    } else {
      console.warn(`sitemap, collection slug invalid, id:${collection._id}`);
    }
  }

  for (const blog of blogListQueryResult) {
    if (blog.slug) {
      const lastModified = new Date(blog._updatedAt).toISOString();
      const routeUrl = `/blog/${blog.slug}`;
      // 仅英文版；zh-CN 版与英文重复 noindex
      sitemapList.push(
        { url: `${site_url}${routeUrl}`, lastModified },
      );
    } else {
      console.warn(`sitemap, blog post slug invalid, id:${blog._id}`);
    }
  }

  for (const blogCategory of blogCategoryListQueryResult) {
    if (blogCategory.slug) {
      const lastModified = new Date(blogCategory._updatedAt).toISOString();
      const routeUrl = `/blog/category/${blogCategory.slug}`;
      // 仅英文版；zh-CN 版与英文重复 noindex，分页不进 sitemap
      sitemapList.push(
        { url: `${site_url}${routeUrl}`, lastModified },
      );
    } else {
      console.warn(
        `sitemap, blog category slug invalid, id:${blogCategory._id}`,
      );
    }
  }

  for (const page of pageListQueryResult) {
    if (page.slug) {
      const lastModified = new Date(page._updatedAt).toISOString();
      // Page 页面在顶级 [slug] 路由（如 /about），不是 /page/about
      // 仅英文版；zh-CN 版与英文重复 noindex，privacy/terms 法律页 noindex
      if (page.slug === "privacy" || page.slug === "terms") {
        continue;
      }
      const routeUrl = `/${page.slug}`;
      sitemapList.push(
        { url: `${site_url}${routeUrl}`, lastModified },
      );
    } else {
      console.warn(`sitemap, page slug invalid, id:${page._id}`);
    }
  }

  console.log("sitemap end, size:", sitemapList.length);
  return sitemapList;
}
