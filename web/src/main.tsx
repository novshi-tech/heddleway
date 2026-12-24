import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Refused, SignedOut } from "./lib/api";
import { dropOthers } from "./lib/kept";
import { makeRouter } from "./router";
import "./index.css";

dropOthers();

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (count, error) => !(error instanceof SignedOut || error instanceof Refused) && count < 2 } },
});
const router = makeRouter(queryClient);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
