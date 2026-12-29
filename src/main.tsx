import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { captureCampaign } from "./lib/campaign";

// Before the router renders: an old link's redirect drops the query.
captureCampaign();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
