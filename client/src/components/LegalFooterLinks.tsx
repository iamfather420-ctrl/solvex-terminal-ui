const LEGAL_LINKS = [
  { href: "https://uarefake.com/#terms", label: "Terms" },
  { href: "https://uarefake.com/#privacy", label: "Privacy" },
  { href: "https://uarefake.com/#refund", label: "Refund" },
  { href: "https://uarefake.com/#license", label: "License" },
] as const;

export function LegalFooterLinks() {
  return (
    <nav className="uarefake-legal-links" aria-label="Legal">
      {LEGAL_LINKS.map(link => (
        <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">
          {link.label}
        </a>
      ))}
    </nav>
  );
}
