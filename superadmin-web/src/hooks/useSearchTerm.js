import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Search term shared between the Topbar search bar and a page's own filter box.
 * It lives in the URL (?q=...), so both inputs always stay in sync.
 */
export const useSearchTerm = () => {
    const [params, setParams] = useSearchParams();
    const search = params.get('q') || '';
    const setSearch = useCallback((value) => {
        setParams((prev) => {
            const next = new URLSearchParams(prev);
            if (value) next.set('q', value);
            else next.delete('q');
            return next;
        }, { replace: true });
    }, [setParams]);
    return [search, setSearch];
};
