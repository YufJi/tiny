/**
 * Default WeChat 3.17.5 Skyline built-in component styles injected by the host
 * glue layer at scope 0 ahead of user `app.wxss` so user stylesheets always win.
 */
export const SKYLINE_BUILTIN_COMPONENT_STYLES = `
form, radio-group, checkbox-group, swiper, swiper-item, navigator,
picker, picker-view, picker-view-column, rich-text, movable-area, movable-view,
page-container, root-portal, cover-view, slider, progress {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
}

label {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
}

switch, checkbox, radio, icon {
  display: flex;
  flex-direction: row;
  align-items: center;
  align-self: flex-start;
  flex-shrink: 0;
  box-sizing: border-box;
}

button {
  align-items: center;
  background-color: #f8f8f8;
  border: 0.5px solid rgba(0, 0, 0, 0.2);
  border-radius: 5px;
  box-sizing: border-box;
  color: #000000;
  display: flex;
  flex-direction: row;
  font-size: 18px;
  justify-content: center;
  line-height: 2.55555556;
  margin-left: auto;
  margin-right: auto;
  overflow: hidden;
  padding-left: 14px;
  padding-right: 14px;
  position: relative;
  text-align: center;
}

button[type="primary"] { background-color: #1aad19; color: #ffffff; }
button[type="warn"] { background-color: #e64340; color: #ffffff; }
button[size="mini"] { font-size: 13px; line-height: 2.3; padding-left: 17.42px; padding-right: 17.42px; }
button[plain] { background-color: transparent; border: 1px solid #353535; color: #353535; }
button[type="primary"][plain] { border-color: #1aad19; color: #1aad19; }
button[type="warn"][plain] { border-color: #e64340; color: #e64340; }
button[disabled] { color: rgba(255, 255, 255, 0.6); }
button[disabled][type="default"], button[disabled][type="none"] { background-color: #f7f7f7; color: rgba(0, 0, 0, 0.3); }
button[disabled][type="primary"] { background-color: #9ed99d; color: rgba(255, 255, 255, 0.6); }
button[disabled][type="warn"] { background-color: #ec8b89; color: rgba(255, 255, 255, 0.6); }
button[disabled][plain] { border-color: rgba(0, 0, 0, 0.2); color: rgba(0, 0, 0, 0.2); }
button[loading][type="primary"] { background-color: #179b16; color: rgba(255, 255, 255, 0.6); }
button[loading][type="default"] { background-color: #dedede; color: rgba(0, 0, 0, 0.6); }
button[loading][type="warn"] { background-color: #ce3c39; color: rgba(255, 255, 255, 0.6); }
button[loading][plain] { background-color: transparent; }
button[loading][type="primary"][plain] { color: #1aad19; }
button[loading][type="warn"][plain] { color: #e64340; }
button[loading][type="default"][plain] { color: #353535; }
button[loading][disabled] { background-color: #f7f7f7; color: rgba(0, 0, 0, 0.3); border-color: rgba(0, 0, 0, 0.2); }

.sky-btn-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 100%;
}

.sky-btn-spinner {
  width: 18px;
  height: 18px;
  border-radius: 9px;
  border: 2px solid rgba(255, 255, 255, 0.25);
  border-top-color: #ffffff;
  box-sizing: border-box;
  align-self: flex-start;
}

.sky-switch-wrapper {
  display: flex;
  flex-direction: row;
  align-items: center;
}

.sky-switch-input {
  display: flex;
  flex-direction: row;
  align-items: center;
  box-sizing: border-box;
  width: 52px;
  height: 32px;
  border: 1px solid #dfdfdf;
  border-radius: 16px;
  background-color: #dfdfdf;
  margin-right: 5px;
  position: relative;
  flex-shrink: 0;
}

.sky-switch-input-checked {
  background-color: #04be02;
  border-color: #04be02;
}

.sky-switch-pocket {
  position: absolute;
  left: 0;
  top: 0;
  width: 50px;
  height: 30px;
  border-radius: 15px;
  background-color: #fdfdfd;
}

.sky-switch-thumb {
  position: absolute;
  left: 0;
  top: 0;
  width: 30px;
  height: 30px;
  border-radius: 15px;
  background-color: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
}

.sky-switch-thumb-checked {
  left: 20px;
}

.sky-check-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
}

.sky-check-box {
  display: flex;
  width: 22px;
  height: 22px;
  border-radius: 3px;
  border: 1px solid #d1d1d1;
  background-color: #ffffff;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-sizing: border-box;
}

.sky-check-box-checked {
  border-color: #d1d1d1;
  background-color: #ffffff;
}

.sky-radio-box {
  display: flex;
  width: 22px;
  height: 22px;
  border-radius: 11px;
  border: 1px solid #d1d1d1;
  background-color: #ffffff;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-sizing: border-box;
}

.sky-radio-box-checked {
  background-color: #09bb07;
  border-color: #09bb07;
}

.sky-progress-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.sky-progress-track {
  display: flex;
  flex: 1;
  overflow: hidden;
  background-color: #ebebeb;
  flex-direction: row;
}

slider {
  display: block;
  margin: 10px 18px;
  padding: 0;
}

.sky-slider-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
  width: 100%;
  min-height: 16px;
}

.sky-slider-rail {
  display: flex;
  flex: 1;
  height: 2px;
  border-radius: 5px;
  position: relative;
  flex-direction: row;
  align-items: center;
  background-color: #e9e9e9;
}

.sky-slider-thumb {
  position: absolute;
  border-radius: 50%;
  background-color: #ffffff;
  box-shadow: 0 0 4px rgba(0, 0, 0, 0.2);
}

.sky-slider-value {
  color: #888888;
  font-size: 14px;
  margin-left: 1em;
  text-align: center;
}

.sky-swiper {
  position: relative;
  width: 100%;
  height: 150px;
  overflow: hidden;
}

.sky-swiper-dots {
  display: flex;
  position: absolute;
  left: 0;
  right: 0;
  bottom: 8px;
  flex-direction: row;
  justify-content: center;
  gap: 6px;
}

.sky-swiper-dot {
  width: 8px;
  height: 8px;
  border-radius: 4px;
}

.sky-picker-backdrop {
  position: fixed;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
  background-color: rgba(0, 0, 0, 0.45);
  justify-content: flex-end;
  z-index: 9500;
}

.sky-picker-sheet {
  background-color: #ffffff;
  border-radius: 16px 16px 0 0;
  padding: 12px 16px 24px 16px;
  gap: 6px;
}

.sky-picker-item {
  padding: 12px 10px;
  border-radius: 8px;
  align-items: center;
  justify-content: center;
}

.sky-page-container-mask {
  position: fixed;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 9000;
}

.sky-movable-area {
  position: relative;
  overflow: hidden;
  width: 10px;
  height: 10px;
}

.sky-movable-view {
  position: absolute;
  left: 0;
  top: 0;
}
`
