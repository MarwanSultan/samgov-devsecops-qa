pipeline {
  agent any

  triggers {
    cron('H 3 * * 1')
    pollSCM('H/5 * * * *')
  }

  options {
    timestamps()
    disableConcurrentBuilds()
    skipDefaultCheckout(false)
  }

  parameters {
    choice(name: 'TARGET_ENV', choices: ['mock', 'alpha', 'prod'], description: 'Live targets require the sam-gov-api-key Jenkins credential.')
    choice(name: 'TEST_SUITE', choices: ['smoke', 'regression', 'api', 'ui'], description: 'Select the suite to execute.')
    string(name: 'TEST_TAGS', defaultValue: '', description: 'Optional Playwright grep expression, for example @negative.')
  }

  stages {
    stage('Install, Typecheck & Audit') {
      steps {
        sh '''
          set -eu
          docker run --rm \
            -v "$WORKSPACE:/workspace" \
            -w /workspace \
            node:24-bookworm-slim \
            sh -lc 'npm ci && npm run typecheck && npm run security:audit'
        '''
      }
    }

    stage('Build Test Image') {
      steps {
        sh 'docker compose --profile api --profile ui --profile smoke --profile regression --profile mock-ci build'
      }
    }

    stage('Resolve Run Target') {
      steps {
        script {
          def timerCause = currentBuild.getBuildCauses('hudson.triggers.TimerTrigger$TimerTriggerCause')
          def userCause = currentBuild.getBuildCauses('hudson.model.Cause$UserIdCause')
          env.RESOLVED_TARGET_ENV = timerCause ? 'alpha' : (userCause ? params.TARGET_ENV : 'mock')
          env.RESOLVED_TEST_SUITE = timerCause ? 'regression' : (userCause ? params.TEST_SUITE : 'regression')
          echo "Running ${env.RESOLVED_TEST_SUITE} against ${env.RESOLVED_TARGET_ENV}."
        }
      }
    }

    stage('Parallel Test Suites') {
      parallel {
        stage('API Tests') {
          when {
            expression { env.RESOLVED_TEST_SUITE in ['api', 'smoke', 'regression'] }
          }
          steps {
            script {
              withEnv(["TEST_TAGS=${params.TEST_TAGS}"]) {
                if (env.RESOLVED_TARGET_ENV == 'mock') {
                  sh "docker compose --profile api run --rm -e TEST_TAGS -e REPORT_SUFFIX=api-${env.BUILD_NUMBER} api-tests"
                } else {
                  withCredentials([string(credentialsId: 'sam-gov-api-key', variable: 'SAM_API_KEY')]) {
                    sh """
                      set +x
                      if [ '${env.RESOLVED_TARGET_ENV}' = 'alpha' ]; then API_BASE='https://api-alpha.sam.gov'; else API_BASE='https://api.sam.gov'; fi
                      docker compose --profile api run --rm --no-deps \\
                        -e SAM_ENV='${env.RESOLVED_TARGET_ENV}' \\
                        -e SAM_API_KEY_MODE=query \\
                        -e SAM_API_KEY -e SAM_API_BASE_URL="\\$API_BASE" \\
                        -e TEST_TAGS -e REPORT_SUFFIX=api-${env.BUILD_NUMBER} api-tests
                    """
                  }
                }
              }
            }
          }
        }

        stage('UI Tests') {
          when {
            expression { env.RESOLVED_TEST_SUITE in ['ui', 'smoke', 'regression'] }
          }
          steps {
            script {
              withEnv(["TEST_TAGS=${params.TEST_TAGS}"]) {
                if (env.RESOLVED_TARGET_ENV == 'mock') {
                  sh "docker compose --profile ui run --rm -e TEST_TAGS -e REPORT_SUFFIX=ui-${env.BUILD_NUMBER} ui-tests"
                } else {
                  sh """
                    set +x
                    if [ '${env.RESOLVED_TARGET_ENV}' = 'alpha' ]; then UI_BASE='https://alpha.sam.gov'; else UI_BASE='https://sam.gov'; fi
                    docker compose --profile ui run --rm --no-deps \\
                      -e SAM_ENV='${env.RESOLVED_TARGET_ENV}' \\
                      -e SAM_UI_BASE_URL="\\$UI_BASE" \\
                      -e TEST_TAGS -e REPORT_SUFFIX=ui-${env.BUILD_NUMBER} ui-tests
                  """
                }
              }
            }
          }
        }
      }
    }
  }

  post {
    always {
      junit allowEmptyResults: true, testResults: 'reports/*-junit.xml'
      script {
        def resultPaths = ['api', 'ui'].collect { "allure-results/${it}-${env.BUILD_NUMBER}" }
          .findAll { fileExists(it) }
        if (resultPaths) {
          allure includeProperties: false, results: resultPaths.collect { [path: it] }
        }
      }
      publishHTML(target: [
        allowMissing: true,
        alwaysLinkToLastBuild: true,
        keepAll: true,
        reportDir: "playwright-report/api-${env.BUILD_NUMBER}",
        reportFiles: 'index.html',
        reportName: 'Playwright API Report'
      ])
      publishHTML(target: [
        allowMissing: true,
        alwaysLinkToLastBuild: true,
        keepAll: true,
        reportDir: "playwright-report/ui-${env.BUILD_NUMBER}",
        reportFiles: 'index.html',
        reportName: 'Playwright UI Report'
      ])
      archiveArtifacts allowEmptyArchive: true, artifacts: 'allure-results/**,playwright-report/**,reports/**,test-results/**', fingerprint: true
    }
    failure {
      echo 'Tests failed. Review the archived JUnit, Allure, Playwright, trace, screenshot, and video artifacts.'
    }
    cleanup {
      sh 'docker compose down --remove-orphans || true'
    }
  }
}
