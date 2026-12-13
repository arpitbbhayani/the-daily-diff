import { initAuth, subscribeAuth } from './auth';
import { fetchAllEditionReads, type EditionReadRecord } from './userStore';

export function initArchiveProgress() {
	const cells = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-archive-day]'));
	if (cells.length === 0) return;

	const summaryBar = document.getElementById('archive-progress-bar');
	const summaryText = document.getElementById('archive-progress-summary');

	const cellByDay = new Map<string, { el: HTMLAnchorElement; total: number; baseTitle: string }>();
	cells.forEach((el) => {
		const day = el.getAttribute('data-archive-day') || '';
		const total = Number(el.getAttribute('data-story-count') || '0');
		const baseTitle = el.getAttribute('title') || `${total} stories`;
		if (day) {
			cellByDay.set(day, { el, total, baseTitle });
		}
	});

	function clearProgress() {
		cellByDay.forEach(({ el, baseTitle }) => {
			el.classList.remove('is-edition-partial', 'is-edition-complete');
			el.setAttribute('title', baseTitle);
			el.querySelector('.cal-progress-bar')?.remove();
			el.querySelector('.cal-complete-badge')?.remove();
		});
		if (summaryBar) summaryBar.hidden = true;
	}

	function renderProgress(readsMap: Map<string, EditionReadRecord>) {
		clearProgress();

		let completeCount = 0;
		let partialCount = 0;

		readsMap.forEach((record, day) => {
			const entry = cellByDay.get(day);
			if (!entry) return;

			const readCount = record.storyIds.length;
			if (readCount <= 0) return;

			const total = entry.total || record.totalStories || readCount;
			const pct = Math.min(100, Math.round((readCount / total) * 100));

			if (readCount >= total) {
				completeCount++;
				entry.el.classList.add('is-edition-complete');
				entry.el.setAttribute('title', `${readCount}/${total} stories read · Complete`);

				const badge = document.createElement('span');
				badge.className = 'cal-complete-badge';
				badge.setAttribute('aria-hidden', 'true');
				badge.innerHTML =
					'<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
				entry.el.appendChild(badge);
			} else {
				partialCount++;
				entry.el.classList.add('is-edition-partial');
				entry.el.setAttribute('title', `${readCount}/${total} stories read`);

				const bar = document.createElement('span');
				bar.className = 'cal-progress-bar';
				bar.setAttribute('aria-hidden', 'true');
				const fill = document.createElement('span');
				fill.className = 'cal-progress-fill';
				fill.style.width = `${Math.max(12, pct)}%`;
				bar.appendChild(fill);
				entry.el.appendChild(bar);
			}
		});

		if (summaryBar && summaryText) {
			if (completeCount === 0 && partialCount === 0) {
				summaryBar.hidden = true;
			} else {
				const parts: string[] = [];
				if (completeCount > 0) {
					parts.push(`${completeCount} ${completeCount === 1 ? 'edition' : 'editions'} completed`);
				}
				if (partialCount > 0) {
					parts.push(`${partialCount} in progress`);
				}
				summaryText.textContent = parts.join(' · ');
				summaryBar.hidden = false;
			}
		}
	}

	let loadedUid: string | null = null;

	initAuth();
	subscribeAuth(async (user, ready) => {
		if (!ready) return;
		if (!user) {
			loadedUid = null;
			clearProgress();
			return;
		}
		if (loadedUid === user.uid) return;
		loadedUid = user.uid;

		try {
			const readsMap = await fetchAllEditionReads(user.uid);
			renderProgress(readsMap);
		} catch (err) {
			console.warn('Failed to load archive read progress:', err);
		}
	});
}
