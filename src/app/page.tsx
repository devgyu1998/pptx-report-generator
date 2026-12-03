import { ReportGenerator } from "@/components/report-generator";

export default function Home() {
  return (
    <>
      <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center px-4 sm:px-8">
          <div className="font-bold">PPTX 보고서 생성기</div>
        </div>
      </header>
      <ReportGenerator />
    </>
  );
}
