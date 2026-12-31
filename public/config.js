// Runtime configuration for self-hosted deployments. Edit after deploy;
// no rebuild is needed. Example: serve U8g2 .c fonts through the local
// font service (tools/font-service) instead of the CDN directly:
//
//   window.LOPAKA_CONFIG = {u8g2FontBase: '/fonts'};
//
// Optional AI panel defaults (base URL/model only — never put an API key in
// this file; each user supplies their own key in the panel, stored locally):
//
//   window.LOPAKA_CONFIG = {ai: {baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini'}};
window.LOPAKA_CONFIG = window.LOPAKA_CONFIG || {};
