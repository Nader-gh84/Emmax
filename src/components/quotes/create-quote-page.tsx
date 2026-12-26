"use client";

import { useState } from "react";
import { PreInvoiceVoiceCapture } from "@/components/quotes/pre-invoice-voice-capture";
import {
  ProjectsProcessColumn,
  newProjectWorkflowSteps,
} from "@/components/quotes/projects-process-column";
import styles from "@/components/quotes/projects-page.module.css";

export function CreateQuotePage() {
  const [quoteTitle, setQuoteTitle] = useState("");

  return (
    <main className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1>Create Quote</h1>
          <p>Tap the mic and describe the work and materials.</p>
        </div>
      </div>
      <div className={styles.grid}>
        <PreInvoiceVoiceCapture
          onProjectCreated={() => undefined}
          onProjectNameChange={setQuoteTitle}
        />
        <ProjectsProcessColumn
          projectTitle={quoteTitle.trim() || "New quote"}
          steps={newProjectWorkflowSteps()}
          busy={false}
          interactive={false}
          onStepAction={() => undefined}
        />
      </div>
    </main>
  );
}
