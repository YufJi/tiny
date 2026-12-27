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

export const SKYLINE_BUTTON_STYLES = `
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

/* Ported from WeChat Skyline 3.17.5 WASkylineStyle.css (button section). */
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
`
