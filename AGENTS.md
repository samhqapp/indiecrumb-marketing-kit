# indiecrumb-marketing-kit

```javascript
function afterKitChange(change) { // npm package create-indiecrumb-marketing
  if (change.isBigOrMajor) return npmPublish(); // new feature, changed CLI or file layout, breaking change
  return mergeOnly(); // fixes, prompt wording, small tweaks wait for the next big release
}
```

**Notes & References**
- npm publish cadence (owner, 2026-12-11): publish only on a big or major change, never after every small PR.
