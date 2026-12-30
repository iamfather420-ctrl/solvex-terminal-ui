import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";
import GuestPreview from "./pages/GuestPreview";
import Verification from "./pages/Verification";
import WorkspaceRoute from "./pages/WorkspaceRoute";
import { NeonAuthPages } from "./components/NeonAuthPages";

function Router() {
  return <Switch><Route path="/" component={Home} /><Route path="/intake" component={GuestPreview} /><Route path="/workspace" component={WorkspaceRoute} /><Route path="/guest-preview" component={GuestPreview} /><Route path="/verification">{() => <Verification />}</Route><Route path="/verification/:jobId">{params => <Verification requestedJobId={params.jobId} />}</Route><Route path="/auth/sign-in" component={NeonAuthPages} /><Route path="/auth/consent" component={NeonAuthPages} /><Route path="/404" component={NotFound} /><Route component={NotFound} /></Switch>;
}

export default function App() {
  return <ErrorBoundary><ThemeProvider defaultTheme="dark"><TooltipProvider><Toaster theme="dark" /><Router /></TooltipProvider></ThemeProvider></ErrorBoundary>;
}
