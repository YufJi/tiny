export const SKYLINE_FORM_CONTROL_STYLES = `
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
`
