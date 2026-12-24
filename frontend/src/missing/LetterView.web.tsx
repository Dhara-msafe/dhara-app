import React from 'react';

/** Shows the finished letter on the page, exactly as it will print. */
export const LetterView = ({ html, title }: { html: string; title: string }) =>
  <iframe data-testid="missing-letter" title={title} srcDoc={html} sandbox="" style={{ width: '100%', height: 520, border: '1px solid #D8CCB0', borderRadius: 14, background: '#fff' }} />;
