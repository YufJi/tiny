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
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0;
  background-color: transparent;
  box-sizing: border-box;
}

.sky-btn-inner {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  height: 44px;
  min-height: 44px;
  padding: 8px 18px;
  border-radius: 6px;
  background-color: #f2f2f2;
  color: #111111;
  font-size: 17px;
  font-weight: 500;
  box-sizing: border-box;
}

.sky-btn-mini {
  height: 30px;
  min-height: 30px;
  padding: 4px 12px;
  font-size: 13px;
}

.sky-btn-primary {
  background-color: #07c160;
  color: #ffffff;
}

.sky-btn-warn {
  background-color: #fa5151;
  color: #ffffff;
}

.sky-btn-plain {
  background-color: transparent;
  border: 1px solid #353535;
  color: #353535;
}

.sky-btn-plain-primary {
  background-color: transparent;
  border: 1px solid #07c160;
  color: #07c160;
}

.sky-btn-plain-warn {
  background-color: transparent;
  border: 1px solid #fa5151;
  color: #fa5151;
}

.sky-btn-disabled {
  opacity: 0.45;
}

.sky-switch-track {
  display: flex;
  width: 52px;
  height: 32px;
  border-radius: 16px;
  padding: 2px;
  flex-direction: row;
  align-items: center;
  flex-shrink: 0;
  background-color: #dfdfdf;
  box-sizing: border-box;
}

.sky-switch-thumb {
  display: flex;
  width: 28px;
  height: 28px;
  border-radius: 14px;
  flex-shrink: 0;
  background-color: #ffffff;
}

.sky-check-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
}

.sky-check-box {
  display: flex;
  width: 22px;
  height: 22px;
  border-radius: 4px;
  border: 1px solid #d1d1d1;
  background-color: #ffffff;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-sizing: border-box;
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

.sky-slider-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 36px;
}

.sky-slider-rail {
  display: flex;
  flex: 1;
  height: 4px;
  border-radius: 2px;
  position: relative;
  flex-direction: row;
  align-items: center;
}

.sky-slider-thumb {
  position: absolute;
  border-radius: 999px;
  border: 1px solid #e0e0e0;
  background-color: #ffffff;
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
