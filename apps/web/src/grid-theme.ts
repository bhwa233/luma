import { themes, TYPES } from "@visactor/vtable";
export const headerHeight = 36;
export const rowHeight = 42;
export function gridTheme(host: HTMLElement, list = false) {
  const style = getComputedStyle(host);
  const color = (key: string) => style.getPropertyValue("--" + key).trim();
  const paper = color("paper"),
    line = color("line"),
    blue = color("blue");
  const common = {
    borderColor: line,
    ...(list ? { borderLineWidth: [1, 0, 1, 0] } : {}),
    fontFamily: style.fontFamily,
    fontWeight: 400,
    padding: [0, 12, 0, 12],
    hover: {
      cellBgColor: color("hover"),
      inlineRowBgColor: list ? color("hover") : paper,
      inlineColumnBgColor: paper,
    },
  };
  return themes.DEFAULT.extends({
    scrollStyle: {
      barToSide: !list,
      width: 6,
      visible: "scrolling",
      scrollRailColor: "transparent",
      scrollSliderColor: color("scroll-thumb"),
      scrollSliderCornerRadius: 6,
    },
    tooltipStyle: {
      fontFamily: style.fontFamily,
      fontSize: 13,
      bgColor: color("bar"),
      color: color("ink"),
      padding: [8, 12, 8, 12],
      maxWidth: 320,
      maxHeight: 200,
    },
    underlayBackgroundColor: paper,
    headerStyle: {
      ...common,
      bgColor: list ? paper : color("bar"),
      fontSize: 13,
      color: color("muted"),
      hover: { ...common.hover, inlineRowBgColor: color("bar") },
    },
    cornerHeaderStyle: {
      ...common,
      bgColor: color("bar"),
      fontSize: 13,
      color: color("muted"),
    },
    rowHeaderStyle: {
      ...common,
      bgColor: paper,
      fontSize: 14,
      color: color("ink"),
    },
    bodyStyle: { ...common, bgColor: paper, fontSize: 14, color: color("ink") },
    frameStyle: { borderLineWidth: 0 },
    selectionStyle: {
      cellBorderColor: blue,
      cellBorderLineWidth: 2,
      cellBgColor: blue + "18",
    },
    checkboxStyle: {
      size: 15,
      checkedFill: blue,
      checkedStroke: blue,
      defaultFill: paper,
      defaultStroke: color("muted"),
    },
    switchStyle: {
      boxWidth: 32,
      boxHeight: 17,
      circleRadius: 6,
      checkedFill: blue,
      uncheckedFill: color("muted"),
      circleFill: "#fff",
    },
    radioStyle: {
      outerRadius: 8,
      innerRadius: 4,
      checkedFill: blue,
      checkedStroke: blue,
      defaultFill: paper,
      defaultStroke: color("muted"),
    },
    buttonStyle: {
      buttonColor: color("bar"),
      buttonBorderColor: line,
      buttonBorderRadius: 5,
      buttonLineWidth: 1,
      buttonPadding: 5,
      buttonHoverColor: color("hover"),
    },
    columnResize: { lineColor: blue, bgColor: blue },
  });
}

export function dots(colors: string[]) {
  if (!colors.length) return;
  const width = colors.length * 10 - 2;
  return {
    type: "svg" as const,
    name: "state-" + colors.join("-"),
    positionType: TYPES.IconPosition.contentLeft,
    width,
    height: 8,
    marginRight: 8,
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      width +
      '" height="8">' +
      colors
        .map(
          (fill, i) =>
            '<circle cx="' +
            (4 + i * 10) +
            '" cy="4" r="4" fill="' +
            fill +
            '"/>',
        )
        .join("") +
      "</svg>",
  };
}

export function overflowTooltip() {
  return {
    // Short grids clip native bubbles when neither side fits the canvas.
    parentElement: document.body,
    isShowOverflowTextTooltip: () =>
      window.matchMedia("(any-hover: hover)").matches,
    confine: true,
    position: TYPES.Placement.bottom,
  };
}
