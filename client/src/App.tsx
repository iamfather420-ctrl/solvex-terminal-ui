import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";

const DaisyRouteGuide = lazy(() => import("@/components/DaisyRouteGuide"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const GuestPreview = lazy(() => import("@/pages/GuestPreview"));
const Verification = lazy(() => import("@/pages/Verification"));
const WorkspaceRoute = lazy(() => import("@/pages/WorkspaceRoute"));
const ProductOpen = lazy(() => import("@/pages/ProductOpen"));
const NeonAuthPages = lazy(() => import("@/components/NeonAuthPages").then(module => ({ default: module.NeonAuthPages })));

function Router() {
  const [location] = useLocation();
  const routeGuide = ['/intake', '/workspace', '/guest-preview', '/verification'].includes(location) || location.startsWith('/verification/');
  return (
    <Suspense fallback={<div className="uarefake-shell" aria-busy="true" />}>
      <Switch><Route path="/" component={Home} /><Route path="/intake" component={GuestPreview} /><Route path="/workspace" component={WorkspaceRoute} /><Route path="/guest-preview" component={GuestPreview} /><Route path="/verification">{() => <Verification />}</Route><Route path="/verification/:jobId">{params => <Verification requestedJobId={params.jobId} />}</Route><Route path="/products/:productId">{params => <ProductOpen productId={params.productId} />}</Route><Route path="/auth/sign-in" component={NeonAuthPages} /><Route path="/auth/consent" component={NeonAuthPages} /><Route path="/404" component={NotFound} /><Route component={NotFound} /></Switch>
      {routeGuide && (
        <Suspense fallback={null}>
          <DaisyRouteGuide key={location} />
        </Suspense>
      )}
    </Suspense>
  );
}

export default function App() {
  return <ErrorBoundary><ThemeProvider defaultTheme="dark"><TooltipProvider><Toaster theme="dark" /><Router /></TooltipProvider></ThemeProvider></ErrorBoundary>;
}
