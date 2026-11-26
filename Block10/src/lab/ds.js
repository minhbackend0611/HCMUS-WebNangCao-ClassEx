export const version = '3.2.0';

// Deliberately a real registration so the unhealthy Cart artifact can
// demonstrate the same duplicate-definition failure as the lecture.
customElements.define('ds-button', class extends HTMLElement {});
