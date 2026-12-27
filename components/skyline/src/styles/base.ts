export const SKYLINE_BASE_STYLES = `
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
`
