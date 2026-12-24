'use strict'
// Dashboard pages are static templates. Compose them once at startup.
// web/ holds the four pages. web/fragments/ holds markup inserted into them.
const fs = require('node:fs'),
  path = require('node:path')
const { web } = require('../paths.cjs')
const template = name => fs.readFileSync(path.join(web, name), 'utf8')
const brand = template('fragments/brand.html')
const shared = template('fragments/shared.html')
const review = require('./review.cjs')
const page = name =>
  template(name)
    .replace('<!--AGORA_REVIEW-->', review.enabled ? '<a href="/review">Review monitor</a>' : '')
    .replace('<!--AGORA_BRAND-->', () => brand)
    .replace('<!--AGORA_SHARED-->', () => shared)
const gem = size =>
  '<svg class="gem" aria-hidden="true" viewBox="0 0 64 64"><g class="beatHead"><circle cx="32" cy="17" r="14" fill="#F4A728"/><g transform="translate(32 15) scale(0.875)"><circle cx="-8" cy="0" r="2.5" fill="#542F17"/><circle cx="8" cy="0" r="2.5" fill="#542F17"/><path fill="none" d="M-5 5Q0 10 5 5" stroke="#542F17" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g></g><path class="beatArms" fill="none" d="M5 31Q19 43 32 38Q46 37 59 16" stroke="#F4A728" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><path fill="#F4A728" d="M19 37Q32 30 45 37L40 53Q38 61 32 61Q26 61 24 53Z"/><path class="beatStick" fill="none" d="M54 20L60 3" stroke="#F4A728" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'.replace(
    'viewBox="0 0 64 64"',
    'viewBox="0 0 64 64" width="' + size + '" height="' + size + '"'
  )
const assets = /^\/Agora-(?:Iris-17|Loading)-(?:light|dark)\.svg$/
module.exports = {
  review: review.enabled ? template('review.html') : null,
  panel: page('workspace.html'),
  home: page('team-hub.html'),
  lab: page('team-lab.html'),
  sizing: page('sizing.html'),
  // Appended to Team Hub and Workspace respectively. Both share globals with their host page.
  smokeUI: template('fragments/smoke.html'),
  conversationPanel: template('fragments/orchestrator.html')
    .replace('ICON32', () => gem(36))
    .replace('ICON28', () => gem(28)),
  // Brand images are the only static files the service exposes.
  asset(url) {
    return assets.test(url) ? fs.readFileSync(path.join(web, 'assets', url.slice(1))) : null
  }
}
