// © 2019 Google LLC.  All rights reserved.
//
// This software is subject to the Google Cloud Terms of Service, as
// modified by the "General Software Terms" of the Google Cloud Service Specific Terms, available at: https://cloud.google.com/terms/service-terms.

import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

const mockAdd = jest.fn();
global.looker = {
  plugins: {
    visualizations: {
      add: mockAdd,
    },
  },
};
global.LookerCharts = {
  Utils: {
    textForCell: jest.fn((cell) =>
      cell && cell.rendered != null ? String(cell.rendered) : String(cell?.value ?? "")
    ),
    openDrillMenu: jest.fn(),
  },
};

require("../calendar_visualization/calendar_chart_container");

function buildQueryResponse({
  dimCount = 1,
  measCount = 1,
  measLabelShort = "Flights",
  measLabel = "Total Flights",
  valueFormat = "#,##0",
  useTableCalcOnly = false,
} = {}) {
  const dims = Array.from({ length: dimCount }, (_, i) => ({
    name: `date_dim_${i}`,
    label_short: i === 0 ? "Date" : `Dim ${i}`,
    label: `Date Dim ${i}`,
  }));
  const measures = Array.from({ length: measCount }, (_, i) => ({
    name: `meas_${i}`,
    label_short: i === 0 ? measLabelShort : `M${i}`,
    label: i === 0 ? measLabel : `Measure ${i}`,
    value_format: valueFormat,
  }));
  return {
    fields: {
      dimensions: useTableCalcOnly ? [] : dims,
      dimension_like: dims,
      measures: useTableCalcOnly ? [] : measures,
      measure_like: measures,
    },
  };
}

function buildRows(datesAndVals = [
  ["2025-01-15", 10, "10"],
  ["2025-06-20", 50, "50"],
  ["2025-12-25", 100, "100"],
]) {
  return datesAndVals.map(([dateStr, val, rendered]) => ({
    date_dim_0: { value: dateStr },
    meas_0: { value: val, rendered: rendered ?? String(val), links: [] },
  }));
}

function defaultConfig(overrides = {}) {
  return {
    color_picker: ["#7FCDAE", "#B1DB7A", "#EE7772"],
    formatting_override: "",
    rounded: false,
    outline: "month",
    label_year: true,
    label_month: true,
    viz_show_legend: true,
    focus_tooltip: true,
    outline_weight: 1,
    cell_color: "#ffffff",
    outline_color: "#000000",
    cell_reducer: 1,
    axis_label_color: "#282828",
    ...overrides,
  };
}

describe("Calendar Heatmap visualization", () => {
  let vis;
  let element;
  let done;
  let originalGetBBoxDescriptor;
  let didPatchGetBBox = false;

  beforeEach(() => {
    expect(mockAdd).toHaveBeenCalledTimes(1);
    global.LookerCharts.Utils.textForCell.mockClear();
    global.LookerCharts.Utils.openDrillMenu.mockClear();
    vis = Object.assign({}, mockAdd.mock.calls[0][0], {
      addError: jest.fn(),
      clearErrors: jest.fn(),
    });

    didPatchGetBBox = false;
    if (window.SVGElement) {
      originalGetBBoxDescriptor = Object.getOwnPropertyDescriptor(
        window.SVGElement.prototype,
        "getBBox"
      );
      window.SVGElement.prototype.getBBox = () => ({
        x: 0,
        y: 0,
        width: 40,
        height: 20,
      });
      didPatchGetBBox = true;
    }

    document.body.innerHTML = '<div id="vis-root"></div>';
    element = document.getElementById("vis-root");
    element.getBoundingClientRect = () => ({
      width: 900,
      height: 400,
      top: 0,
      left: 0,
      bottom: 400,
      right: 900,
    });

    done = jest.fn();
    act(() => {
      vis.create(element, {});
    });
  });

  afterEach(() => {
    if (element) {
      act(() => {
        ReactDOM.unmountComponentAtNode(element);
      });
    }
    document.body.innerHTML = "";
    if (didPatchGetBBox && window.SVGElement) {
      if (originalGetBBoxDescriptor) {
        Object.defineProperty(
          window.SVGElement.prototype,
          "getBBox",
          originalGetBBoxDescriptor
        );
      } else {
        delete window.SVGElement.prototype.getBBox;
      }
      originalGetBBoxDescriptor = undefined;
      didPatchGetBBox = false;
    }
  });

  it("registers id, label, and expected Style/Advanced options", () => {
    expect(vis.id).toBe("heatmap_chart");
    expect(vis.label).toBe("Calendar Heatmap");
    expect(vis.options.color_picker.default).toHaveLength(12);
    expect(vis.options.outline.default).toBe("month");
    expect(vis.options.rounded.default).toBe(false);
    expect(vis.options.outline_weight.default).toBe(1);
    expect(vis.options.cell_reducer.default).toBe(1);
    expect(vis.options.axis_label_color.default).toBe("#282828");
  });

  it("validates measure count, dimension count, and empty data, always invoking done()", () => {
    // 0 measures
    vis.updateAsync(buildRows(), element, defaultConfig(), buildQueryResponse({ measCount: 0 }), undefined, done);
    expect(vis.addError).toHaveBeenLastCalledWith({
      title: "No Measures",
      message: "This chart requires measures.",
    });

    // > 1 measures
    vis.updateAsync(buildRows(), element, defaultConfig(), buildQueryResponse({ measCount: 2 }), undefined, done);
    expect(vis.addError).toHaveBeenLastCalledWith({
      title: "Wrong input data.",
      message: "This chart requires 1 measure.",
    });

    // > 1 dimensions
    vis.updateAsync(buildRows(), element, defaultConfig(), buildQueryResponse({ dimCount: 2 }), undefined, done);
    expect(vis.addError).toHaveBeenLastCalledWith({
      title: "Wrong input data.",
      message: "This chart requires 1 dimension.",
    });

    // 0 dimensions
    vis.updateAsync(buildRows(), element, defaultConfig(), buildQueryResponse({ dimCount: 0 }), undefined, done);
    expect(vis.addError).toHaveBeenLastCalledWith({
      title: "No Dimensions",
      message: "This chart requires dimensions.",
    });

    // 0 rows
    vis.updateAsync([], element, defaultConfig(), buildQueryResponse(), undefined, done);
    expect(vis.addError).toHaveBeenLastCalledWith({
      title: "No Results",
      message: "",
    });

    expect(done).toHaveBeenCalledTimes(5);
    expect(vis.clearErrors).toHaveBeenCalledTimes(5);
  });

  it("renders single-year and multi-year calendars (including table calculations) with populated day fills, zero-value fallback, and default config fallback", () => {
    // Single-year render with table-calculation query shape (dimensions: [], measures: []) and null value_format
    act(() => {
      vis.updateAsync(
        buildRows(),
        element,
        defaultConfig(),
        buildQueryResponse({ useTableCalcOnly: true, valueFormat: null }),
        undefined,
        done
      );
    });
    expect(done).toHaveBeenCalledTimes(1);
    expect(vis.clearErrors).toHaveBeenCalledTimes(1);
    expect(vis.addError).not.toHaveBeenCalled();
    expect(element.querySelectorAll("g.year")).toHaveLength(1);

    // Multi-year render with unregistered empty config applying baseOptions defaults
    const emptyConfig = {};
    act(() => {
      vis.updateAsync(
        buildRows([
          ["2024-12-30", 0, "0"],
          ["2025-01-15", 50, "50"],
          ["2025-06-20", 100, "100"],
        ]),
        element,
        emptyConfig,
        buildQueryResponse(),
        undefined,
        done
      );
    });

    expect(done).toHaveBeenCalledTimes(2);
    expect(vis.addError).not.toHaveBeenCalled();
    expect(emptyConfig.color_picker).toHaveLength(12);

    expect(element.querySelector("#vis-svg")).not.toBeNull();
    const yearGroups = element.querySelectorAll("g.year");
    expect(yearGroups).toHaveLength(2); // 2024 & 2025

    // Zero-value day gets #FFF; high-value day resolves to highest color in default palette (#EE7772)
    const zeroDay = document.getElementById("D2024-12-30");
    const highDay = document.getElementById("D2025-06-20");
    expect(zeroDay).not.toBeNull();
    expect(zeroDay.getAttribute("fill")).toBe("#FFF");
    expect(highDay).not.toBeNull();
    expect(vis.options.color_picker.default).toContain(highDay.getAttribute("fill"));
    expect(highDay.getAttribute("fill")).toBe("#EE7772");
  });

  it("applies Style options: single-color spectrum, formatting_override, rounded, outline (month/quarter/none), label_year, label_month, and viz_show_legend", () => {
    // Single color + rounded + quarter outline + SSF override + labels & legend ON
    act(() => {
      vis.updateAsync(
        buildRows(),
        element,
        defaultConfig({
          color_picker: ["#1A73E8"],
          formatting_override: "$#,##0",
          rounded: true,
          outline: "quarter",
          label_year: true,
          label_month: true,
          viz_show_legend: true,
          axis_label_color: "#334455",
        }),
        buildQueryResponse(),
        undefined,
        done
      );
    });

    const lowDay = document.getElementById("D2025-01-15");
    const sampleDay = document.getElementById("D2025-06-20");
    const maxDay = document.getElementById("D2025-12-25");
    expect(sampleDay.getAttribute("rx")).toBe("100");
    expect(sampleDay.getAttribute("ry")).toBe("100");
    expect(sampleDay.querySelector("title").textContent).toBe("2025-06-20: $50");
    expect(sampleDay.getAttribute("fill")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(lowDay.getAttribute("fill").toLowerCase()).toBe("#fafafa");
    expect(maxDay.getAttribute("fill").toLowerCase()).toBe("#1a73e8");
    expect(element.querySelectorAll("path.month")).toHaveLength(4); // 4 quarters in 1 year
    expect(element.querySelectorAll(".monthLabel")).toHaveLength(12);
    expect(element.querySelector(".monthLabel").getAttribute("fill")).toBe("#334455");
    expect(element.querySelectorAll("g.year > text")).toHaveLength(1);
    expect(element.querySelector("g.year > text").textContent).toBe("2025");
    expect(element.querySelectorAll(".legendLinear circle.swatch")).toHaveLength(5);

    // Month outline (12 paths)
    act(() => {
      vis.updateAsync(
        buildRows(),
        element,
        defaultConfig({ outline: "month", rounded: false }),
        buildQueryResponse(),
        undefined,
        done
      );
    });
    expect(element.querySelectorAll("path.month")).toHaveLength(12);
    expect(document.getElementById("D2025-06-20").getAttribute("rx")).toBe("0");

    // Outline none + labels & legend OFF
    act(() => {
      vis.updateAsync(
        buildRows(),
        element,
        defaultConfig({
          outline: "none",
          label_year: false,
          label_month: false,
          viz_show_legend: false,
        }),
        buildQueryResponse(),
        undefined,
        done
      );
    });
    expect(element.querySelectorAll("path.month")).toHaveLength(0);
    expect(element.querySelectorAll(".monthLabel")).toHaveLength(0);
    expect(element.querySelectorAll("g.year > text")).toHaveLength(0);
    expect(element.querySelectorAll(".legendLinear .swatch")).toHaveLength(0);
  });

  it("applies Advanced options: cell_color, outline_color, outline_weight, and cell_reducer", () => {
    act(() => {
      vis.updateAsync(
        buildRows(),
        element,
        defaultConfig({
          cell_color: "#abcdef",
          outline_color: "#112233",
          outline_weight: 3.5,
          cell_reducer: 0.5,
          outline: "month",
        }),
        buildQueryResponse(),
        undefined,
        done
      );
    });

    const dayRect = document.getElementById("D2025-06-20");
    const outlinePath = element.querySelector("path.month");
    expect(dayRect.getAttribute("stroke")).toBe("#abcdef");
    expect(Number(dayRect.getAttribute("width"))).toBeCloseTo((900 / 60) * 0.5, 5);
    expect(outlinePath.getAttribute("stroke")).toBe("#112233");
    expect(outlinePath.getAttribute("stroke-width")).toBe("3.5");
  });

  it("shows tooltip with dimension/measure labels on populated and zero cells, suppresses empty/null cells, and honors focus_tooltip", () => {
    act(() => {
      vis.updateAsync(
        buildRows([
          ["2025-01-10", 0, "0"],
          ["2025-03-15", null, "∅"],
          ["2025-06-20", 50, "50"],
        ]),
        element,
        defaultConfig({ focus_tooltip: true }),
        buildQueryResponse({ measLabelShort: "", measLabel: "Total Flights" }),
        undefined,
        done
      );
    });

    const zeroDay = document.getElementById("D2025-01-10");
    const nullDay = document.getElementById("D2025-03-15");
    const populatedDay = document.getElementById("D2025-06-20");
    const emptyDay = document.getElementById("D2025-02-02");
    const tooltip = element.querySelector("div.tooltip");

    // Hover empty day and "∅" null day -> tooltip stays hidden
    emptyDay.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    expect(tooltip.style.opacity).toBe("0");
    nullDay.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    expect(tooltip.style.opacity).toBe("0");

    // Hover numeric zero day -> tooltip MUST be visible with measure value "0"
    zeroDay.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    expect(tooltip.style.opacity).toBe("0.9");
    expect(tooltip.textContent).toContain("2025-01-10");
    expect(tooltip.textContent).toMatch(/Total Flights:\s*0\b/);
    zeroDay.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }));
    expect(tooltip.style.opacity).toBe("0");

    // Hover populated day -> tooltip displays date & fallback measure.label; focus dims other days
    populatedDay.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    expect(tooltip.style.opacity).toBe("0.9");
    expect(tooltip.textContent).toContain("Date: 2025-06-20");
    expect(tooltip.textContent).toContain("Total Flights:");
    expect(tooltip.textContent).toContain("50");
    expect(emptyDay.style.opacity).toBe("0.4");
    expect(populatedDay.style.opacity).toBe("1");

    // Mouseleave -> hides tooltip and restores opacity
    populatedDay.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }));
    expect(tooltip.style.opacity).toBe("0");
    expect(emptyDay.style.opacity).toBe("1");

    // focus_tooltip = false still displays tooltip without dimming other cells
    act(() => {
      vis.updateAsync(
        buildRows(),
        element,
        defaultConfig({ focus_tooltip: false }),
        buildQueryResponse(),
        undefined,
        done
      );
    });
    const dayAfter = document.getElementById("D2025-06-20");
    const otherAfter = document.getElementById("D2025-02-02");
    const tooltipAfter = element.querySelector("div.tooltip");
    dayAfter.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    expect(tooltipAfter.style.opacity).toBe("0.9");
    expect(otherAfter.style.opacity).not.toBe("0.4");
  });

  it("dims non-matching days on month and year label hover and restores on mouseleave", () => {
    act(() => {
      vis.updateAsync(
        buildRows([
          ["2024-01-15", 10, "10"],
          ["2025-06-20", 50, "50"],
        ]),
        element,
        defaultConfig({ label_year: true, label_month: true }),
        buildQueryResponse(),
        undefined,
        done
      );
    });

    const janLabel = element.querySelectorAll(".monthLabel")[0];
    const janDay = document.getElementById("D2024-01-15");
    const junDay = document.getElementById("D2025-06-20");

    janLabel.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    expect(junDay.style.opacity).toBe("0.2");
    expect(janDay.style.opacity).not.toBe("0.2");
    janLabel.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }));
    expect(junDay.style.opacity).toBe("1");

    const year2024Label = element.querySelectorAll("g.year > text")[0];
    year2024Label.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    expect(junDay.style.opacity).toBe("0.2");
    expect(janDay.style.opacity).not.toBe("0.2");
    year2024Label.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }));
    expect(junDay.style.opacity).toBe("1");
  });

  it("supports legend swatch hover/click filtering and still calls done() if drawCalendar throws", () => {
    act(() => {
      vis.updateAsync(
        buildRows(),
        element,
        defaultConfig({ formatting_override: "$#,##0", viz_show_legend: true }),
        buildQueryResponse(),
        undefined,
        done
      );
    });

    const legendCells = element.querySelectorAll(".legendLinear g.cell");
    expect(legendCells.length).toBeGreaterThan(0);

    // Hovering a legend swatch formats threshold numbers into the tooltip
    const tooltip = element.querySelector("div.tooltip");
    legendCells[0].dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    expect(tooltip.style.opacity).toBe("0.9");
    expect(tooltip.textContent).toContain("$");
    legendCells[0].dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    expect(tooltip.style.opacity).toBe("0");

    // Clicking a legend swatch toggles .hidden on matching swatch & day cells and suppresses tooltip on hidden days.
    // Normalize jsdom hex fill to browser rgb(...) so hexToRgb comparison matches as in browsers.
    const firstSwatch = legendCells[0].querySelector(".swatch");
    const janDay = document.getElementById("D2025-01-15");
    firstSwatch.style.fill = "rgb(127, 205, 174)";
    janDay.style.fill = "rgb(127, 205, 174)";
    legendCells[0].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(firstSwatch.classList.contains("hidden")).toBe(true);
    expect(janDay.classList.contains("hidden")).toBe(true);

    // Hovering a hidden day suppresses the tooltip
    janDay.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    expect(tooltip.style.opacity).toBe("0");

    // Verify finally block invokes done() even when drawCalendar throws
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const doneOnError = jest.fn();
    try {
      act(() => {
        vis.updateAsync(
          buildRows(),
          element,
          defaultConfig({ color_picker: null }), // causes TypeError in drawCalendar
          buildQueryResponse(),
          undefined,
          doneOnError
        );
      });
      expect(doneOnError).toHaveBeenCalledTimes(1);
      expect(errSpy).toHaveBeenCalled();
    } finally {
      errSpy.mockRestore();
    }
  });
});
