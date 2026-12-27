import { Component } from 'react';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'Đã xảy ra lỗi hiển thị ngoài ý muốn.',
    };
  }

  componentDidCatch(error) {
    if (import.meta.env.DEV) {
      console.error('[LUCID ErrorBoundary]', error);
    }
  }

  handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.href = '/';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-cream px-4 text-center text-ink">
          <p className="text-[11px] font-semibold tracking-[0.26em] text-bronze-text uppercase">
            LUCID
          </p>
          <h1 className="mt-3 font-serif text-3xl font-semibold">Đã xảy ra lỗi hiển thị</h1>
          <p className="mt-2 max-w-md text-sm text-muted-strong">{this.state.message}</p>
          <button
            type="button"
            onClick={this.handleReload}
            className="mt-6 inline-flex min-h-[44px] items-center justify-center bg-ink px-6 text-xs font-semibold tracking-[0.16em] text-canvas uppercase hover:bg-neutral-800"
          >
            Quay về trang chủ
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
