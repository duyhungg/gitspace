import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { PreferencesProvider } from "./lib/i18n";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <PreferencesProvider>
      <App />
    </PreferencesProvider>
  </React.StrictMode>
);
