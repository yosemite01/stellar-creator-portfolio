import Link from '@/components/ui/link';

export function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t border-border/40 bg-background/50 backdrop-blur-sm">
      <div className="page-container py-12 sm:py-16">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 mb-8">
          {/* Brand */}
          <div className="sm:col-span-2 lg:col-span-1">
            <div className="flex items-center gap-2 mb-4">
              <svg
                aria-hidden="true"
                viewBox="0 0 180 180"
                width="32"
                height="32"
                className="shrink-0 rounded-lg"
              >
                <rect width="180" height="180" rx="40" fill="#6166F1" />
                <rect x="44" y="49" width="92" height="23" rx="11.5" fill="white" />
                <rect x="78.5" y="49" width="23" height="82" rx="11.5" fill="white" />
              </svg>
              <span className="font-bold text-lg text-foreground">Tamgora</span>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              The platform connecting world-class creators with exceptional opportunities.
            </p>
          </div>

          {/* Navigation */}
          <div>
            <h3 className="font-semibold text-foreground mb-4 text-sm uppercase tracking-wide">Platform</h3>
            <nav aria-label="Platform" className="space-y-3">
              <Link href="/" className="block text-sm text-muted-foreground hover:text-primary transition-colors">
                Home
              </Link>
              <Link href="/creators" className="block text-sm text-muted-foreground hover:text-primary transition-colors">
                Creators
              </Link>
              <Link href="/bounties" className="block text-sm text-muted-foreground hover:text-primary transition-colors">
                Bounties
              </Link>
              <Link href="/leaderboard" className="block text-sm text-muted-foreground hover:text-primary transition-colors">
                Leaderboard
              </Link>
            </nav>
          </div>

          {/* Company */}
          <div>
            <h3 className="font-semibold text-foreground mb-4 text-sm uppercase tracking-wide">Company</h3>
            <nav aria-label="Company" className="space-y-3">
              <Link href="/about" className="block text-sm text-muted-foreground hover:text-primary transition-colors">
                About Us
              </Link>
            </nav>
          </div>

          {/* Legal */}
          <div>
            <h3 className="font-semibold text-foreground mb-4 text-sm uppercase tracking-wide">Legal</h3>
            <nav aria-label="Legal" className="space-y-3">
              <Link href="/privacy" className="block text-sm text-muted-foreground hover:text-primary transition-colors">
                Privacy Policy
              </Link>
              <Link href="/terms" className="block text-sm text-muted-foreground hover:text-primary transition-colors">
                Terms of Service
              </Link>
            </nav>
          </div>
        </div>

        {/* Bottom */}
        <div className="border-t border-border pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <p className="text-xs sm:text-sm text-muted-foreground">
            &copy; {currentYear} Tamgora. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
