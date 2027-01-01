import authConfig from "@/auth.config";
import { routing } from "@/i18n/routing";
import {
  DEFAULT_LOGIN_REDIRECT,
  apiAuthPrefix,
  authRoutes,
  publicRoutes,
} from "@/routes";
import NextAuth from "next-auth";
import createMiddleware from "next-intl/middleware";
import { NextResponse } from "next/server";

/**
 * https://www.youtube.com/watch?v=1MTyCvS05V4
 * Next Auth V5 - Advanced Guide (2024)
 */
const { auth } = NextAuth(authConfig);

// next-intl middleware handles locale detection, rewriting & redirects
const intlMiddleware = createMiddleware(routing);

// Strip the locale prefix from a pathname (e.g. `/zh-CN/auth/login` -> `/auth/login`)
function getPathnameWithoutLocale(pathname: string): string {
  for (const locale of routing.locales) {
    if (pathname === `/${locale}`) return "/";
    if (pathname.startsWith(`/${locale}/`)) {
      return pathname.slice(locale.length + 1);
    }
  }
  return pathname;
}

// Read the locale from a pathname, falling back to the default locale
function getLocaleFromPathname(pathname: string): string {
  for (const locale of routing.locales) {
    if (pathname === `/${locale}` || pathname.startsWith(`/${locale}/`)) {
      return locale;
    }
  }
  return routing.defaultLocale;
}

// Build a pathname with the locale prefix applied (no prefix for default locale)
function localizePathname(locale: string, pathname: string): string {
  if (locale === routing.defaultLocale) return pathname;
  return `/${locale}${pathname}`;
}

// since we have put role in user session, so we can know the role of the user
export default auth((req) => {
  const { nextUrl } = req;
  const pathname = nextUrl.pathname;
  const isLoggedIn = !!req.auth;

  // Sanity Studio routes do not need locale handling or NextAuth gate;
  // it lives outside /[locale] and relies on Sanity's own auth (CORS + token).
  if (pathname.startsWith("/admin")) {
    return null;
  }

  // API routes (NextAuth callback, error page, webhooks, etc.) must never be
  // locale-prefixed or redirected by next-intl; pass them through untouched.
  if (pathname.startsWith("/api")) {
    return NextResponse.next();
  }

  // Redirect legacy /zh* URLs to /zh-CN (locale renamed from "zh" to "zh-CN").
  // 301 keeps previously crawled hreflang links working.
  if (pathname === "/zh" || pathname.startsWith("/zh/")) {
    const newPath = `/zh-CN${pathname.slice(3)}${nextUrl.search}`;
    return Response.redirect(new URL(newPath, nextUrl), 301);
  }

  // 2027-01-01 SEO 清理（排期 01-01/01-02）：8 个 /group 页与 2 个 0 工具分类页 301 下架。
  // 映射来源：逐页实测——group 页是下辖 2~4 个分类页工具的并集，落点取并集中最主要的分类；
  // 0 工具分类落点取上级 /category（主题不同，不并入具体分类）。
  const legacyRedirects: Record<string, string> = {
    "/group/video": "/category/ai-video-generator",
    "/group/image-design": "/category/ai-image-generator",
    "/group/voice-audio": "/category/ai-voice-generator",
    "/group/writing-text": "/category/ai-translator",
    "/group/productivity": "/category/ai-chatbot",
    "/group/marketing-advertising": "/category/ai-marketing",
    "/group/coding-dev": "/category/ai-code-generator",
    "/group": "/category",
    "/category/ai-creative-suite": "/category",
    "/category/ai-voice-cloning": "/category/ai-voice-generator",
  };
  const normalizedPath =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  const redirectTarget = legacyRedirects[normalizedPath];
  if (redirectTarget) {
    return Response.redirect(
      new URL(`${redirectTarget}${nextUrl.search}`, nextUrl),
      301,
    );
  }

  // For page routes, let next-intl handle the locale first
  const intlResponse = intlMiddleware(req);

  // Auth checks operate on the pathname without the locale prefix
  const pathnameWithoutLocale = getPathnameWithoutLocale(pathname);
  const locale = getLocaleFromPathname(pathname);

  // do nothing if on api auth routes
  if (pathnameWithoutLocale.startsWith(apiAuthPrefix)) {
    return intlResponse;
  }

  const isAuthRoute = authRoutes.includes(pathnameWithoutLocale);

  // redirect to dashboard if logged in and on auth routes
  if (isAuthRoute) {
    if (isLoggedIn) {
      console.log("middleware, redirecting to dashboard");
      return Response.redirect(
        new URL(localizePathname(locale, DEFAULT_LOGIN_REDIRECT), nextUrl),
      );
    }
    return intlResponse;
  }

  const isPublicRoute = publicRoutes.some((route) =>
    new RegExp(`^${route}$`).test(pathnameWithoutLocale),
  );

  // 仅受保护的功能页（需要登录的）未登录才跳登录；
  // 其它路径（包括不存在的页面）未登录直接放行，由路由层返回 404 或渲染。
  const protectedPrefixes = [
    "/dashboard",
    "/settings",
    "/submit",
    "/edit",
    "/publish",
    "/payment",
  ];
  const isProtectedPage = protectedPrefixes.some(
    (p) => pathnameWithoutLocale === p || pathnameWithoutLocale.startsWith(`${p}/`),
  );

  if (!isLoggedIn && !isPublicRoute && isProtectedPage) {
    let callbackUrl = pathname;
    if (nextUrl.search) {
      callbackUrl += nextUrl.search;
    }

    const encodedCallbackUrl = encodeURIComponent(callbackUrl);

    return Response.redirect(
      new URL(
        `${localizePathname(locale, "/auth/login")}?callbackUrl=${encodedCallbackUrl}`,
        nextUrl,
      ),
    );
  }

  return intlResponse;
});

// https://nextjs.org/docs/app/building-your-application/routing/middleware#matcher
// https://clerk.com/docs/references/nextjs/auth-middleware#usage
export const config = {
  // /api (incl. /api/auth) must NOT run through this middleware: the wrapped
  // NextAuth `auth` layer re-issues the session cookie on responses passing
  // through it, which overwrites the signout handler's cookie deletion and
  // makes sign-out ineffective. API auth checks live in the route handlers.
  matcher: ["/((?!.+\\.[\\w]+$|_next|api).*)", "/"],
};
