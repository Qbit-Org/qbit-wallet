import log from 'loglevel';
import React from 'react';

import { colors } from '@/ui/theme/colors';
import { Button } from '../Button';
import { Column } from '../Column';
import { Content } from '../Content';
import { Icon } from '../Icon';
import { Layout } from '../Layout';
import { Text } from '../Text';
import { withI18n } from '../withI18n';

interface ErrorBoundaryProps {
  i18n?: {
    t: (key: string) => string;
  };
}

class ErrorBoundaryComponent extends React.Component<ErrorBoundaryProps> {
  state: {
    hasError: boolean;
  } = {
    hasError: false
  };
  constructor(props) {
    super(props);
  }

  static getDerivedStateFromError(error) {
    log.debug('getDerivedStateFromError', error);
    return { hasError: true, msg: error };
  }

  componentDidCatch(error, info) {
    log.debug('catch error', error, info);
    this.setState({ hasError: true });
  }

  back = () => {
    try {
      window.location.href = 'index.html';
    } catch (e) {
      window.location.replace('index.html');
    }
  };

  refresh = () => {
    try {
      window.location.reload();
    } catch (e) {
      window.location.href = 'index.html';
    }
  };

  render() {
    const { t } = this.props.i18n || { t: (key: string) => key };

    if (this.state.hasError) {
      return (
        <Layout style={{ backgroundColor: colors.background }}>
          <Content>
            <Column justifyCenter itemsCenter full gap="lg" style={{ padding: '20px' }}>
              <div style={{ marginTop: '40px' }}>
                <Icon icon="error-boundary" size={130} />
              </div>

              <Column gap="sm" itemsCenter style={{ marginTop: '10px', marginBottom: '20px' }}>
                <Text preset="title" text={t('oops_something_went_wrong')} textCenter />
                <Text preset="regular" text={t('try_going_back_or_refreshing')} color="textDim" textCenter />
              </Column>

              <Column gap="md" fullX style={{ maxWidth: '400px' }}>
                <Button
                  preset="primary"
                  text={t('go_back')}
                  style={{
                    width: 'min(280px, 100%)',
                    height: '48px',
                    flexShrink: 0,
                    borderRadius: 12,
                    marginBottom: '10px'
                  }}
                  onClick={this.back}
                />
                <Button
                  preset="default"
                  text={t('refresh_page')}
                  style={{
                    borderRadius: 12,
                    height: '48px',
                    width: 'min(280px, 100%)'
                  }}
                  onClick={this.refresh}
                />
              </Column>
            </Column>
          </Content>
        </Layout>
      );
    }

    return (this.props as any).children;
  }
}

export const ErrorBoundary = withI18n(ErrorBoundaryComponent);
