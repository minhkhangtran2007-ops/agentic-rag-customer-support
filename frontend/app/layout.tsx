// Bố cục ứng dụng Next.js, cung cấp font, ngôn ngữ và theme cho toàn trang.
import type { Metadata } from "next";
import { Be_Vietnam_Pro, Inter } from "next/font/google";
import Providers from "./providers";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700", "800"],
});
const beVietnamPro = Be_Vietnam_Pro({
  variable: "--font-be-vietnam-pro",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "Trợ Lý CSKH AI — Hệ thống phân tích và đề xuất xử lý phản hồi",
  description:
    "Hệ thống tự động phân loại, trích xuất SOP và đề xuất hướng xử lý khiếu nại.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="vi"
      className={`${inter.variable} ${beVietnamPro.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  );
}
