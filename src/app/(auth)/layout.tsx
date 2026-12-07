export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="text-xl font-semibold text-primary">Platforma HCM</div>
          <div className="text-sm text-muted-foreground">Administrarea personalului</div>
        </div>
        {children}
      </div>
    </main>
  );
}
