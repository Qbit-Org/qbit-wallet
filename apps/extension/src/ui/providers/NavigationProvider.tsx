import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate as useNavigateOrigin } from 'react-router-dom';

import { NavigationContext, NavigationContextType, RouteTypes, useChain } from '@qbit/wallet-state';
import { getExplorerUrl } from '@qbit/wallet-shared';

import { enteringUnlockReplaces } from '../pages/Account/UnlockScreen/unlockEntry';
import { routes } from '../pages/MainRoute';
import { openExtensionInTab } from '../web/tabs';

export function useNavigate() {
  const navigate = useNavigateOrigin();
  const navigatingRef = useRef(false);
  // Set once this provider's own effects have run. react-router 6.3.0 made
  // its navigate() do nothing until then, as it armed it in a passive effect,
  // which runs after the screens' effects in the commit that mounts the
  // router; 7 arms it in a layout effect, before them. So a route a screen
  // asks for from its mount effect in that commit still does nothing, as in
  // 1.0.13: Home's redirect to the unlock screen on a page restored locked
  // leaves the unlock screen to Layout's redirect, with no route state, and
  // Touch ID is offered there by itself. Steps back are window history, and
  // never were held.
  const effectsRanRef = useRef(false);
  useEffect(() => {
    effectsRanRef.current = true;
  }, []);

  return useCallback(
    (routKey: RouteTypes | '#back' | '/', state?: any, pathState?: any, options?: { replace?: boolean }) => {
      if (!effectsRanRef.current && routKey !== '#back') {
        return;
      }
      if (navigatingRef.current) {
        return;
      }

      navigatingRef.current = true;
      const replace = options?.replace === true;

      if (routKey.startsWith('/')) {
        navigate(routKey, { state, replace });
        navigatingRef.current = false;
        return;
      }

      if (routKey === '#back') {
        window.history.back();
        navigatingRef.current = false;
        return;
      }

      if (!routes[routKey]) {
        navigatingRef.current = false;
        return;
      }

      const route: any = routes[routKey];
      if (route.getDynamicPath) {
        const path = route.getDynamicPath(pathState);
        navigate(path, { replace, state });
        navigatingRef.current = false;
        return;
      }

      navigate(
        {
          pathname: route.path
        },
        { replace, state }
      );

      navigatingRef.current = false;
    },
    [navigate]
  );
}

export function NavigationProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();

  const chain = useChain();
  const value = useMemo<NavigationContextType>(
    () => ({
      navigate: (screenName: RouteTypes, state?: any) => {
        navigate(screenName, state);
      },
      poptotop() {
        //   navigation.dispatch(StackActions.popToTop())
      },
      goBack: () => {
        window.history.go(-1);
      },
      replace: (screenName: RouteTypes, state?: any) => {
        navigate(screenName, state, undefined, { replace: true });
      },
      navToTab: () => {
        navigate('MainScreen');
      },
      navToLock: (params?: any) => {
        // With Layout's redirect, one lock leaves one unlock entry.
        navigate('UnlockScreen', params, undefined, { replace: enteringUnlockReplaces() });
      },
      navToWelcome: () => {
        // todo
      },
      getRouteState<T>(): T {
        return (location.state || {}) as T;
      },

      navToUrl: (url: string) => {
        window.open(url);
      },

      navToExplorerTx: (txid: string) => {
        const url = getExplorerUrl(chain, 'tx', txid);
        if (url) {
          window.open(url);
        }
      },

      navToExplorerAddress: (address: string) => {
        const url = getExplorerUrl(chain, 'address', address);
        if (url) {
          window.open(url);
        }
      },

      navToMarketPlace() {
        const url = `${chain.websiteUrl}/market`;
        window.open(url);
      },
      navToTest: () => {
        // todo
      },
      navToRootHome: () => {
        navigate('/');
      },
      openExtensionInTab: async () => {
        await openExtensionInTab('index.html', {});
        window.close();
      }
    }),
    [navigate, chain, location.state]
  );

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}
