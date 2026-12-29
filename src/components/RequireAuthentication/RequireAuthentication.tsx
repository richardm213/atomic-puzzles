import "./RequireAuthentication.css";

import { type ReactNode, useEffect, useRef } from "react";

import { useAuth } from "../../context/AuthContext";
import { RouteLoadingFallback } from "../RouteLoadingFallback/RouteLoadingFallback";

export const LoginButton = ({ children = "Log in with Lichess" }: { children?: ReactNode }) => {
  const { login } = useAuth();
  const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  return (
    <button className="loginButton" type="button" onClick={() => void login(returnTo)}>
      <img src="/images/brands/lichess.svg" alt="" aria-hidden="true" />
      {children}
    </button>
  );
};

export const PuzzleLoginScreen = ({
  feature = "puzzles",
  guestAction,
  focusHeading = false,
}: {
  feature?: string | undefined;
  guestAction?: { label: string; onClick: () => void } | undefined;
  focusHeading?: boolean;
}) => {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focusHeading) headingRef.current?.focus();
  }, [focusHeading]);

  return (
    <div className="authenticationGate">
      <section className="authenticationGatePanel" aria-labelledby="authentication-gate-title">
        <h1
          id="authentication-gate-title"
          ref={headingRef}
          tabIndex={focusHeading ? -1 : undefined}
        >
          Log in to access {feature}
        </h1>
        <LoginButton />
        {guestAction ? (
          <button
            type="button"
            className="authenticationGateSecondary"
            onClick={guestAction.onClick}
          >
            {guestAction.label}
          </button>
        ) : null}
      </section>
    </div>
  );
};

export const RequireAuthentication = ({
  children,
  feature,
  signedOutFallback = <PuzzleLoginScreen feature={feature} />,
}: {
  children: ReactNode;
  feature?: string | undefined;
  signedOutFallback?: ReactNode;
}) => {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) return <RouteLoadingFallback />;
  return isAuthenticated ? children : signedOutFallback;
};
