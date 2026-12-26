const WECHAT_BUTTON_LOADING_SVG_LIGHT =
  "data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23ffffff' opacity='0.95' transform='rotate(0 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23ffffff' opacity='0.87' transform='rotate(30 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23ffffff' opacity='0.79' transform='rotate(60 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23ffffff' opacity='0.71' transform='rotate(90 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23ffffff' opacity='0.63' transform='rotate(120 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23ffffff' opacity='0.55' transform='rotate(150 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23ffffff' opacity='0.47' transform='rotate(180 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23ffffff' opacity='0.39' transform='rotate(210 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23ffffff' opacity='0.31' transform='rotate(240 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23ffffff' opacity='0.23' transform='rotate(270 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23ffffff' opacity='0.15' transform='rotate(300 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23ffffff' opacity='0.08' transform='rotate(330 50 50) translate(0 -30)'/%3E" +
  '%3C/svg%3E'

const WECHAT_BUTTON_LOADING_SVG_DARK =
  "data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23000000' opacity='0.65' transform='rotate(0 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23000000' opacity='0.59' transform='rotate(30 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23000000' opacity='0.53' transform='rotate(60 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23000000' opacity='0.47' transform='rotate(90 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23000000' opacity='0.41' transform='rotate(120 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23000000' opacity='0.35' transform='rotate(150 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23000000' opacity='0.29' transform='rotate(180 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23000000' opacity='0.24' transform='rotate(210 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23000000' opacity='0.19' transform='rotate(240 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23000000' opacity='0.14' transform='rotate(270 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23000000' opacity='0.10' transform='rotate(300 50 50) translate(0 -30)'/%3E" +
  "%3Crect x='46.5' y='40' width='7' height='20' rx='3.5' ry='3.5' fill='%23000000' opacity='0.06' transform='rotate(330 50 50) translate(0 -30)'/%3E" +
  '%3C/svg%3E'

/**
 * Default WeChat 3.17.5 Skyline built-in component styles injected by the host
 * glue layer at scope 0 ahead of user `app.wxss` so user stylesheets always win.
 */
export const SKYLINE_BUILTIN_COMPONENT_STYLES = `
form, radio-group, checkbox-group, swiper, swiper-item, navigator,
picker, picker-view, picker-view-column, rich-text, movable-area, movable-view,
page-container, root-portal, cover-view, cover-image, slider, progress, match-media {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
}

cover-image {
  overflow: hidden;
}

match-media {
  width: 100%;
}

swiper {
  width: 100%;
  height: 150px;
  overflow: hidden;
}

swiper-item {
  width: 100%;
  height: 100%;
  flex-shrink: 0;
}

picker-view {
  position: relative;
  width: 100%;
  height: 220px;
  overflow: hidden;
}

picker-view-column {
  flex: 1;
  min-width: 0;
  height: 100%;
  overflow: hidden;
}

movable-area {
  position: relative;
  overflow: hidden;
  width: 10px;
  height: 10px;
}

movable-view {
  position: absolute;
  left: 0;
  top: 0;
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
  overflow: hidden;
  padding-left: 14px;
  padding-right: 14px;
  position: relative;
  text-align: center;
  width: 100%;
}

/* Ported from WeChat Skyline 3.17.5 WASkylineStyle.css (button section).
   State classes wx-button-* are toggled by form-controls.ts observers, like WeChat. */
button.wx-button-size-normal {
  flex-direction: row;
  align-items: center;
  justify-content: center;
  margin-left: auto;
  margin-right: auto;
}
button.wx-button-size-mini {
  flex-direction: row;
  align-items: center;
  justify-content: center;
  align-self: flex-start;
  flex-shrink: 0;
  font-size: 13px;
  line-height: 2.3;
  padding-left: 17.42px;
  padding-right: 17.42px;
  width: auto;
}
button.wx-button-type-default { background-color: #f8f8f8; color: #000000; }
button.wx-button-type-primary { background-color: #1aad19; color: #ffffff; }
button.wx-button-type-warn { background-color: #e64340; color: #ffffff; }

button.wx-button-loading {
  flex-direction: row;
  align-items: center;
  justify-content: center;
}
button.wx-button-loading.wx-button-type-default,
button.wx-button-loading.wx-button-type-none { background-color: #dedede; color: rgba(0, 0, 0, 0.6); }
button.wx-button-loading.wx-button-type-default.wx-button-plain,
button.wx-button-loading.wx-button-type-none.wx-button-plain { background-color: transparent; color: #353535; }
button.wx-button-loading.wx-button-type-primary { background-color: #179b16; color: rgba(255, 255, 255, 0.6); }
button.wx-button-loading.wx-button-type-primary.wx-button-plain { background-color: transparent; color: #1aad19; }
button.wx-button-loading.wx-button-type-warn { background-color: #ce3c39; color: rgba(255, 255, 255, 0.6); }
button.wx-button-loading.wx-button-type-warn.wx-button-plain { background-color: transparent; color: #e64340; }

button.wx-button-disabled { color: rgba(255, 255, 255, 0.6); }
button.wx-button-disabled.wx-button-type-default,
button.wx-button-disabled.wx-button-type-none { background-color: #f7f7f7; color: rgba(0, 0, 0, 0.3); }
button.wx-button-disabled.wx-button-type-primary { background-color: #9ed99d; }
button.wx-button-disabled.wx-button-type-warn { background-color: #ec8b89; }

button.wx-button-plain { background-color: transparent; border: 1px solid #353535; color: #353535; }
button.wx-button-type-primary.wx-button-plain { background-color: transparent; border: 1px solid #1aad19; color: #1aad19; }
button.wx-button-type-default.wx-button-plain { background-color: transparent; border: 1px solid #353535; color: #353535; }
button.wx-button-type-warn.wx-button-plain { background-color: transparent; border: 1px solid #e64340; color: #e64340; }

button.wx-button-plain.wx-button-disabled,
button.wx-button-type-primary.wx-button-plain.wx-button-disabled,
button.wx-button-type-default.wx-button-plain.wx-button-disabled,
button.wx-button-type-warn.wx-button-plain.wx-button-disabled {
  background-color: transparent;
  border: 1px solid rgba(0, 0, 0, 0.2);
  color: rgba(0, 0, 0, 0.2);
}

.button-hover { background-color: #dedede; color: rgba(0, 0, 0, 0.6); }
.button-hover.wx-button-plain { background-color: transparent; border-color: rgba(53, 53, 53, 0.6); color: rgba(53, 53, 53, 0.6); }
.button-hover.wx-button-type-primary { background-color: #179b16; color: rgba(255, 255, 255, 0.6); }
.button-hover.wx-button-type-primary.wx-button-plain { background-color: transparent; border-color: rgba(26, 173, 25, 0.6); color: rgba(26, 173, 25, 0.6); }
.button-hover.wx-button-type-default { background-color: #dedede; color: rgba(0, 0, 0, 0.6); }
.button-hover.wx-button-type-default.wx-button-plain { background-color: transparent; border-color: rgba(53, 53, 53, 0.6); color: rgba(53, 53, 53, 0.6); }
.button-hover.wx-button-type-warn { background-color: #ce3c39; color: rgba(255, 255, 255, 0.6); }
.button-hover.wx-button-type-warn.wx-button-plain { background-color: transparent; border-color: rgba(230, 67, 64, 0.6); color: rgba(230, 67, 64, 0.6); }

@keyframes wx-button-loading-spin {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}

button.wx-button-loading::before {
  content: " ";
  display: block;
  width: 18px;
  height: 18px;
  margin-right: 4px;
  flex-shrink: 0;
  background-image: url("${WECHAT_BUTTON_LOADING_SVG_LIGHT}");
  animation: wx-button-loading-spin 1s steps(12, end) infinite;
}

button.wx-button-loading.wx-button-type-default::before,
button.wx-button-loading.wx-button-type-none::before,
button.wx-button-loading.wx-button-plain::before {
  background-image: url("${WECHAT_BUTTON_LOADING_SVG_DARK}");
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
  height: 100%;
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

.sky-swiper-dots-vertical {
  display: flex;
  position: absolute;
  right: 8px;
  top: 0;
  bottom: 0;
  flex-direction: column;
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
