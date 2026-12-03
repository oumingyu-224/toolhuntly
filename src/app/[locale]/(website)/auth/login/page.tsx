import { LoginForm } from "@/components/auth/login-form";
import { siteConfig } from "@/config/site";
import { constructMetadata } from "@/lib/metadata";

export const metadata = constructMetadata({
  title: "Login",
  description:
    "Log in to ToolHuntly to submit and manage your AI tool listings, track submission status, and keep your product profile up to date for AI users worldwide.",
  canonicalUrl: `${siteConfig.url}/auth/login`,
  noIndex: true,
});

const LoginPage = () => {
  return <LoginForm className="border-none" />;
};

export default LoginPage;
