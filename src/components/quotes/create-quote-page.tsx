"use client";

import { PreInvoiceVoiceCapture } from "@/components/quotes/pre-invoice-voice-capture";
import styles from "@/components/quotes/projects-page.module.css";

export function CreateQuotePage() {
  return (
    <main className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1>Create Quote</h1>
          <p>Tap the mic and describe the work and materials.</p>
        </div>
      </div>
      <PreInvoiceVoiceCapture onProjectCreated={() => undefined} />
    </main>
  );
}
