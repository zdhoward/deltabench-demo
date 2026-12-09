import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./demo-app/styles.css";
import { App } from "./demo-app/App.js";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
