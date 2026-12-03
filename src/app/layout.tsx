import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// 설계서 7.4: 화면도 PPT와 같은 Pretendard를 쓴다. 가변 글꼴이라 굵기를 따로 적지 않는다
const pretendard = localFont({
  src: "./fonts/PretendardVariable.woff2",
  variable: "--font-pretendard",
  weight: "45 920",
});

export const metadata: Metadata = {
  title: "PPTX 보고서 생성기",
  description: "주제와 데이터 파일로 차트까지 편집 가능한 한국어 PPTX 보고서를 만듭니다.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={`${pretendard.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
