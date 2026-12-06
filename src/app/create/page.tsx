import { Suspense } from "react";
import { Navbar } from "@/components/Navbar";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { FooterGradient } from "@/components/home/FooterGradient";
import { CreationWorkbench } from "@/components/create/CreationWorkbench";

export default function CreatePage() {
  return (
    <ProtectedRoute>
      <main className="home-dashboard-shell min-h-screen text-[#181698]">
        <Navbar />
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 pb-[calc(5rem+env(safe-area-inset-bottom))] pt-6 sm:px-6 md:pb-16 lg:pt-10">
          <Suspense
            fallback={
              <section className="glass-card-strong rounded-[28px] px-5 py-10 text-center text-sm text-slate-500 sm:px-8">
                正在载入创作工作台...
              </section>
            }
          >
            <CreationWorkbench />
          </Suspense>
        </div>
        <FooterGradient />
      </main>
    </ProtectedRoute>
  );
}
