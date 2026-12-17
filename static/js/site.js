/*
 * Small interactive helpers, all optional: the pages work without them.
 * Done: docs menu filter, state filter on the Progress page, benchmark tabs
 * on the home page, search across every commit on the Updates page, copy
 * buttons on code blocks, and folding the page list on narrow screens. Each
 * control stays hidden unless this runs.
 */
(function () {
  function filterDocs(input) {
    var items = document.querySelectorAll(input.getAttribute("data-filter"));
    input.addEventListener("input", function () {
      var query = input.value.trim().toLowerCase();
      items.forEach(function (item) {
        item.hidden = query !== "" && item.textContent.toLowerCase().indexOf(query) === -1;
      });
    });
  }

  function entry(hash, date, subject, url) {
    var item = document.createElement("li");
    item.className = "update";
    var meta = document.createElement("p");
    meta.className = "update-meta";
    var time = document.createElement("time");
    time.dateTime = date;
    time.textContent = date;
    var link = document.createElement("a");
    link.href = url;
    var code = document.createElement("code");
    code.textContent = hash;
    link.appendChild(code);
    meta.appendChild(time);
    meta.appendChild(link);
    var title = document.createElement("p");
    title.className = "update-subject";
    title.textContent = subject;
    item.appendChild(meta);
    item.appendChild(title);
    return item;
  }

  function searchUpdates(input) {
    var commits = null;
    var results = document.getElementById("updates-search-results");
    var status = document.getElementById("updates-search-status");
    var page = document.getElementById("updates-page");
    var pager = document.getElementById("updates-pager");
    // Matches shown at once; refine the query to see others.
    var limit = 100;

    function show() {
      var query = input.value.trim().toLowerCase();
      results.textContent = "";
      var searching = query !== "";
      page.hidden = searching;
      if (pager) {
        pager.hidden = searching;
      }
      if (!searching) {
        status.textContent = "";
        return;
      }
      if (!commits) {
        status.textContent = "Loading commits…";
        return;
      }
      var matches = commits.filter(function (commit) {
        return (commit[0] + " " + commit[1] + " " + commit[2]).toLowerCase().indexOf(query) !== -1;
      });
      matches.slice(0, limit).forEach(function (commit) {
        results.appendChild(entry(commit[0], commit[1], commit[2], commit[3]));
      });
      status.textContent = matches.length + (matches.length === 1 ? " commit matches" : " commits match") +
        (matches.length > limit ? "; showing the first " + limit + "." : ".");
    }

    input.addEventListener("input", show);
    fetch(input.getAttribute("data-search"))
      .then(function (response) {
        return response.json();
      })
      .then(function (data) {
        commits = data;
        show();
      })
      .catch(function () {
        status.textContent = "Search is unavailable; use the page numbers below.";
      });
  }

  function copyButtons() {
    if (!navigator.clipboard) {
      return;
    }
    document.querySelectorAll("pre").forEach(function (block) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "copy";
      button.textContent = "Copy";
      button.addEventListener("click", function () {
        navigator.clipboard.writeText(block.innerText).then(function () {
          button.textContent = "Copied";
          setTimeout(function () {
            button.textContent = "Copy";
          }, 1500);
        });
      });
      block.classList.add("has-copy");
      block.appendChild(button);
    });
  }

  function filterProgress(group) {
    var buttons = group.querySelectorAll("button[data-show]");
    var areas = document.querySelectorAll(".area");
    var items = document.querySelectorAll(".check[data-state]");
    var status = document.getElementById("state-filter-status");
    var labels = {
      works: "works",
      progress: "in progress",
      planned: "planned",
      not_started: "not started"
    };

    function apply(state) {
      var shown = 0;
      buttons.forEach(function (button) {
        button.setAttribute("aria-pressed", button.getAttribute("data-show") === state ? "true" : "false");
      });
      areas.forEach(function (area) {
        var visible = 0;
        area.querySelectorAll(".check[data-state]").forEach(function (item) {
          var keep = state === "all" || item.getAttribute("data-state") === state;
          item.hidden = !keep;
          if (keep) {
            visible += 1;
            shown += 1;
          }
        });
        area.hidden = visible === 0;
      });
      if (!status) {
        return;
      }
      if (state === "all") {
        status.textContent = "";
      } else {
        status.textContent = "Showing " + shown + " of " + items.length +
          " items (" + (labels[state] || state) + ").";
      }
    }

    buttons.forEach(function (button) {
      button.addEventListener("click", function () {
        apply(button.getAttribute("data-show"));
      });
    });
  }

  function benchmarkTabs(list) {
    var tabs = Array.prototype.slice.call(list.querySelectorAll("button[data-tab]"));
    if (!tabs.length) {
      return;
    }

    function activate(targetId) {
      tabs.forEach(function (tab) {
        var on = tab.getAttribute("data-tab") === targetId;
        tab.setAttribute("aria-selected", on ? "true" : "false");
        tab.tabIndex = on ? 0 : -1;
        var panel = document.getElementById(tab.getAttribute("data-tab"));
        if (panel) {
          panel.hidden = !on;
        }
      });
    }

    tabs.forEach(function (tab, index) {
      tab.addEventListener("click", function () {
        activate(tab.getAttribute("data-tab"));
      });
      tab.addEventListener("keydown", function (event) {
        var next = null;
        if (event.key === "ArrowRight") {
          next = (index + 1) % tabs.length;
        } else if (event.key === "ArrowLeft") {
          next = (index - 1 + tabs.length) % tabs.length;
        } else if (event.key === "Home") {
          next = 0;
        } else if (event.key === "End") {
          next = tabs.length - 1;
        }
        if (next !== null) {
          event.preventDefault();
          activate(tabs[next].getAttribute("data-tab"));
          tabs[next].focus();
        }
      });
    });

    activate(tabs[0].getAttribute("data-tab"));
  }

  /* The page list starts folded on narrow screens, above the page itself. */
  function foldMenu() {
    var menu = document.querySelector(".docs-menu");
    if (menu && window.matchMedia("(max-width: 52rem)").matches) {
      menu.open = false;
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    foldMenu();
    document.querySelectorAll("[data-filter]").forEach(function (input) {
      input.closest(".filter").hidden = false;
      filterDocs(input);
    });
    document.querySelectorAll("[data-search]").forEach(function (input) {
      input.closest(".filter").hidden = false;
      searchUpdates(input);
    });
    document.querySelectorAll(".state-filter").forEach(function (group) {
      group.hidden = false;
      filterProgress(group);
    });
    document.querySelectorAll(".bench-tabs").forEach(function (list) {
      list.hidden = false;
      benchmarkTabs(list);
    });
    copyButtons();
  });
})();
