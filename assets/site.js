(() => {
  const mobileMenus = Array.from(document.querySelectorAll(".mobile-site-menu"));

  if (!mobileMenus.length) {
    return;
  }

  document.addEventListener("click", (event) => {
    const target = event.target;

    if (!(target instanceof Element)) {
      return;
    }

    mobileMenus.forEach((menu) => {
      if (!menu.open) {
        return;
      }

      const clickedSummary = target.closest(".mobile-site-menu > summary");
      const clickedLinks = target.closest(".mobile-menu-links");

      if (clickedSummary || clickedLinks) {
        return;
      }

      menu.open = false;
    });
  });

  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") {
      return;
    }

    mobileMenus.forEach((menu) => {
      menu.open = false;
    });
  });
})();

/* Live GitHub star counts with batched fetching and persistent last-known-good caching.
   Elements carry a static verified count in HTML (synced daily by GitHub Actions).
   On load, any saved localStorage count renders immediately, then a single batched API call
   refreshes all public repos when the 1-hour cache expires. Failed, rate-limited, or invalid
   responses never overwrite a saved positive count. */
(() => {
  const starEls = Array.from(document.querySelectorAll("[data-repo-stars]"));

  if (!starEls.length) {
    return;
  }

  const STORAGE_KEY = "gh_stars_lkg_v1";
  const CACHE_TTL_MS = 60 * 60 * 1000;
  const FETCH_TIMEOUT_MS = 8000;

  const isPositiveInt = (value) =>
    typeof value === "number" && Number.isInteger(value) && value > 0;

  const isValidCount = (value) =>
    typeof value === "number" && Number.isInteger(value) && value >= 0;

  const formatStars = (count) =>
    `★ ${count.toLocaleString("en-US")} star${count === 1 ? "" : "s"}`;

  const parseStaticCount = (text) => {
    const match = String(text || "").replace(/,/g, "").match(/(\d+)/);
    return match ? Number(match[1]) : 0;
  };

  const readStore = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { counts: {}, fetchedAt: 0 };
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return { counts: {}, fetchedAt: 0 };
      const counts = {};
      if (parsed.counts && typeof parsed.counts === "object") {
        Object.keys(parsed.counts).forEach((key) => {
          if (isValidCount(parsed.counts[key])) {
            counts[key] = parsed.counts[key];
          }
        });
      }
      const fetchedAt =
        typeof parsed.fetchedAt === "number" && Number.isFinite(parsed.fetchedAt)
          ? parsed.fetchedAt
          : 0;
      return { counts, fetchedAt };
    } catch {
      return { counts: {}, fetchedAt: 0 };
    }
  };

  const writeStore = (store) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Storage unavailable (private mode or quota limit). UI updates still apply.
    }
  };

  const fetchJson = async (url) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const applyCount = (el, count) => {
    if (!isValidCount(count)) return;
    const current = parseStaticCount(el.textContent);
    if (count === 0 && current > 0) return;
    el.textContent = formatStars(count);
  };

  const reposNeeded = Array.from(
    new Set(starEls.map((el) => el.dataset.repoStars).filter(Boolean))
  );
  const store = readStore();

  // Immediately apply last-known-good saved counts so returning visitors stay fresh offline.
  starEls.forEach((el) => {
    const repo = el.dataset.repoStars;
    if (repo && isValidCount(store.counts[repo])) {
      applyCount(el, store.counts[repo]);
    }
  });

  const allCached = reposNeeded.every((repo) => isValidCount(store.counts[repo]));
  const isFresh = store.fetchedAt > 0 && Date.now() - store.fetchedAt < CACHE_TTL_MS;
  if (allCached && isFresh) {
    return;
  }

  const refresh = async () => {
    const owners = Array.from(
      new Set(
        reposNeeded
          .map((full) => full.split("/")[0])
          .filter(Boolean)
      )
    );
    const updatedCounts = { ...store.counts };
    let sawAnySuccess = false;

    for (const owner of owners) {
      const list = await fetchJson(
        `https://api.github.com/users/${encodeURIComponent(owner)}/repos?per_page=100`
      );
      if (Array.isArray(list)) {
        sawAnySuccess = true;
        list.forEach((item) => {
          if (!item || typeof item.full_name !== "string") return;
          const count = item.stargazers_count;
          if (!isValidCount(count)) return;
          if (isPositiveInt(count) || !(item.full_name in updatedCounts)) {
            updatedCounts[item.full_name] = count;
          }
        });
      }
    }

    // Fallback per repo only when missing from the batched user listing (e.g. >100 repos).
    const missing = reposNeeded.filter((repo) => !isValidCount(updatedCounts[repo]));
    await Promise.all(
      missing.map(async (repo) => {
        const data = await fetchJson(`https://api.github.com/repos/${repo}`);
        if (!data || !isValidCount(data.stargazers_count)) return;
        sawAnySuccess = true;
        if (isPositiveInt(data.stargazers_count) || !(repo in updatedCounts)) {
          updatedCounts[repo] = data.stargazers_count;
        }
      })
    );

    if (!sawAnySuccess) {
      return;
    }

    starEls.forEach((el) => {
      const repo = el.dataset.repoStars;
      if (repo && isValidCount(updatedCounts[repo])) {
        applyCount(el, updatedCounts[repo]);
      }
    });

    writeStore({ counts: updatedCounts, fetchedAt: Date.now() });
  };

  refresh();
})();
