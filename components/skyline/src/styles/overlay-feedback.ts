export const SKYLINE_OVERLAY_FEEDBACK_STYLES = `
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

root-portal.wx-root-portal-enabled {
  position: absolute;
  width: 0;
  height: 0;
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
