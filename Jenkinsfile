import groovy.json.JsonSlurperClassic

def stageTime(long timestamp) {
  new Date(timestamp).format("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", TimeZone.getTimeZone('UTC'))
}

def recordStage(String id, String name, String status, long startedAt) {
  long completedAt = System.currentTimeMillis()
  sh 'mkdir -p reports/dashboard/stages'
  def record = [
    id: id,
    name: name,
    status: status,
    durationMs: Math.max(0, completedAt - startedAt),
    startedAt: stageTime(startedAt),
    completedAt: stageTime(completedAt)
  ]
  writeFile file: "reports/dashboard/stages/${id}.json", text: groovy.json.JsonOutput.toJson(record)
}

def stageErrorStatus(error) {
  error.getClass().getSimpleName().contains('FlowInterrupted') ? 'ABORTED' : 'FAILURE'
}

def publishGithubCommitStatus(String state, String description) {
  try {
    withCredentials([string(credentialsId: 'github-status-token', variable: 'GITHUB_TOKEN')]) {
      withEnv([
        'GITHUB_REPOSITORY=MarwanSultan/samgov-devsecops-qa',
        "GITHUB_SHA=${env.GIT_COMMIT ?: ''}",
        "GITHUB_STATUS_STATE=${state}",
        'GITHUB_STATUS_CONTEXT=jenkins/samgov-devsecops-qa',
        "GITHUB_STATUS_TARGET_URL=${env.BUILD_URL ?: ''}",
        "GITHUB_STATUS_DESCRIPTION=${description}"
      ]) {
        sh 'set +x; node scripts/dashboard/publish-github-status.mjs'
      }
    }
  } catch (Exception error) {
    echo "GitHub commit status '${state}' was not published. Verify the github-status-token credential, its commit-status permission, and GitHub connectivity."
  }
}

pipeline {
  agent any

  triggers {
    cron('H 3 * * 1')
    pollSCM('H/5 * * * *')
  }

  options {
    timestamps()
    disableConcurrentBuilds()
    skipDefaultCheckout(true)
  }

  parameters {
    choice(name: 'TARGET_ENV', choices: ['mock', 'alpha', 'prod'], description: 'Live targets require the sam-gov-api-key Jenkins credential.')
    choice(name: 'TEST_SUITE', choices: ['smoke', 'regression', 'api', 'ui'], description: 'Select the suite to execute.')
    string(name: 'TEST_TAGS', defaultValue: '', description: 'Optional Playwright grep expression, for example @negative.')
  }

  stages {
    stage('Source Checkout') {
      steps {
        script {
          long startedAt = System.currentTimeMillis()
          String status = 'SUCCESS'
          try {
            deleteDir()
            checkout scm
          } catch (Exception error) {
            status = stageErrorStatus(error)
            throw error
          } finally {
            recordStage('checkout', 'Source checkout', status, startedAt)
          }
        }
      }
    }

    stage('GitHub Pending Status') {
      steps {
        script {
          publishGithubCommitStatus('pending', 'Jenkins QA pipeline is running')
        }
      }
    }

    stage('Dependency Installation') {
      steps {
        script {
          long startedAt = System.currentTimeMillis()
          String status = 'SUCCESS'
          try {
            sh '''
              set -eu
              docker run --rm \
                -e HUSKY=0 \
                -v "$WORKSPACE:/workspace" \
                -w /workspace \
                node:24-bookworm-slim \
                npm ci
            '''
          } catch (Exception error) {
            status = stageErrorStatus(error)
            throw error
          } finally {
            recordStage('dependencies', 'Dependency installation', status, startedAt)
          }
        }
      }
    }

    stage('TypeScript Validation') {
      steps {
        script {
          long startedAt = System.currentTimeMillis()
          String status = 'SUCCESS'
          try {
            sh '''
              docker run --rm \
                -v "$WORKSPACE:/workspace" \
                -w /workspace \
                node:24-bookworm-slim \
                npm run typecheck
            '''
          } catch (Exception error) {
            status = stageErrorStatus(error)
            throw error
          } finally {
            recordStage('typescript', 'TypeScript validation', status, startedAt)
          }
        }
      }
    }

    stage('Security Audit') {
      steps {
        script {
          long startedAt = System.currentTimeMillis()
          String status = 'SUCCESS'
          try {
            sh '''
              set -eu
              mkdir -p reports/dashboard
              docker run --rm \
                -v "$WORKSPACE:/workspace" \
                -w /workspace \
                node:24-bookworm-slim \
                sh -lc 'set +e; npm audit --audit-level=high --json > reports/dashboard/npm-audit.json; result=$?; set -e; exit "$result"'
            '''
          } catch (Exception error) {
            status = stageErrorStatus(error)
            throw error
          } finally {
            recordStage('security-audit', 'Security audit', status, startedAt)
          }
        }
      }
    }

    stage('Docker Image Construction') {
      steps {
        script {
          long startedAt = System.currentTimeMillis()
          String status = 'SUCCESS'
          try {
            sh 'docker compose --profile api --profile ui --profile smoke --profile regression --profile mock-ci build'
          } catch (Exception error) {
            status = stageErrorStatus(error)
            throw error
          } finally {
            recordStage('docker-build', 'Docker image construction', status, startedAt)
          }
        }
      }
    }

    stage('Resolve Run Target') {
      steps {
        script {
          long startedAt = System.currentTimeMillis()
          String status = 'SUCCESS'
          try {
            def timerCause = currentBuild.getBuildCauses('hudson.triggers.TimerTrigger$TimerTriggerCause')
            def userCause = currentBuild.getBuildCauses('hudson.model.Cause$UserIdCause')
            env.RESOLVED_TARGET_ENV = timerCause ? 'alpha' : (userCause ? params.TARGET_ENV : 'mock')
            env.RESOLVED_TEST_SUITE = timerCause ? 'regression' : (userCause ? params.TEST_SUITE : 'regression')
            echo "Running ${env.RESOLVED_TEST_SUITE} against ${env.RESOLVED_TARGET_ENV}."
          } catch (Exception error) {
            status = stageErrorStatus(error)
            throw error
          } finally {
            recordStage('resolve-target', 'Run target resolution', status, startedAt)
          }
        }
      }
    }

    stage('Parallel Test Suites') {
      failFast false
      parallel {
        stage('API Test Execution') {
          when {
            expression { env.RESOLVED_TEST_SUITE in ['api', 'smoke', 'regression'] }
          }
          steps {
            script {
              long startedAt = System.currentTimeMillis()
              String status = 'SUCCESS'
              try {
                catchError(buildResult: 'FAILURE', stageResult: 'FAILURE', catchInterruptions: false) {
                  try {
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
                  } catch (Exception error) {
                    status = stageErrorStatus(error)
                    throw error
                  }
                }
              } finally {
                recordStage('api-tests', 'API test execution', status, startedAt)
              }
            }
          }
        }

        stage('UI Test Execution') {
          when {
            expression { env.RESOLVED_TEST_SUITE in ['ui', 'smoke', 'regression'] }
          }
          steps {
            script {
              long startedAt = System.currentTimeMillis()
              String status = 'SUCCESS'
              try {
                catchError(buildResult: 'FAILURE', stageResult: 'FAILURE', catchInterruptions: false) {
                  try {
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
                  } catch (Exception error) {
                    status = stageErrorStatus(error)
                    throw error
                  }
                }
              } finally {
                recordStage('ui-tests', 'UI test execution', status, startedAt)
              }
            }
          }
        }
      }
    }
  }

  post {
    always {
      script {
        long buildStartedAt = currentBuild.startTimeInMillis
        String selection = env.RESOLVED_TEST_SUITE ?: params.TEST_SUITE ?: 'regression'
        List expectedSuites = (selection in ['api', 'ui']) ? [selection] : ['api', 'ui']
        String expectedSuitesValue = expectedSuites.join(',')

        def dashboardEnvironment = {
          def causes = currentBuild.getBuildCauses()
          def triggerSummary = causes.collect { cause ->
            cause.shortDescription ?: cause._class ?: 'Unknown trigger'
          }.join('; ')
          long elapsed = Math.max(0, System.currentTimeMillis() - buildStartedAt)
          [
            "DASHBOARD_STRICT=true",
            "DASHBOARD_EXPECTED_SUITES=${expectedSuitesValue}",
            "DASHBOARD_BUILD_STATUS=${currentBuild.currentResult ?: 'NOT_RECORDED'}",
            "DASHBOARD_BUILD_DURATION_MS=${elapsed}",
            "DASHBOARD_BUILD_TIMESTAMP=${stageTime(buildStartedAt)}",
            "DASHBOARD_TRIGGER=${triggerSummary}",
            "RESOLVED_TARGET_ENV=${env.RESOLVED_TARGET_ENV ?: params.TARGET_ENV ?: 'NOT_RECORDED'}",
            "RESOLVED_TEST_SUITE=${selection}"
          ]
        }
        def generateDashboard = {
          withEnv(dashboardEnvironment()) {
            sh '''
              docker run --rm \
                -v "$WORKSPACE:/workspace" \
                -w /workspace \
                -e BUILD_NUMBER -e BUILD_URL \
                -e BRANCH_NAME -e GIT_BRANCH -e GIT_COMMIT \
                -e DASHBOARD_STRICT -e DASHBOARD_EXPECTED_SUITES \
                -e DASHBOARD_BUILD_STATUS -e DASHBOARD_BUILD_DURATION_MS \
                -e DASHBOARD_BUILD_TIMESTAMP -e DASHBOARD_TRIGGER \
                -e RESOLVED_TARGET_ENV -e RESOLVED_TEST_SUITE \
                node:24-bookworm-slim \
                node scripts/dashboard/generate.mjs
            '''
          }
        }

        stage('Dashboard Generation') {
          long generationStartedAt = System.currentTimeMillis()
          String generationStatus = 'SUCCESS'
          try {
            sh 'mkdir -p reports/dashboard/stages reports/dashboard/history'
            [
              ['api-tests', 'API test execution', expectedSuites.contains('api') ? 'NOT_RECORDED' : 'SKIPPED'],
              ['ui-tests', 'UI test execution', expectedSuites.contains('ui') ? 'NOT_RECORDED' : 'SKIPPED']
            ].each { stageInfo ->
              if (!fileExists("reports/dashboard/stages/${stageInfo[0]}.json")) {
                recordStage(stageInfo[0], stageInfo[1], stageInfo[2], System.currentTimeMillis())
              }
            }

            try {
              int currentNumber = env.BUILD_NUMBER.toInteger()
              int firstNumber = Math.max(1, currentNumber - 10)
              for (int previousNumber = firstNumber; previousNumber < currentNumber; previousNumber++) {
                copyArtifacts(
                  projectName: env.JOB_NAME,
                  selector: specific("${previousNumber}"),
                  filter: 'reports/dashboard/dashboard.json',
                  target: "reports/dashboard/history/${previousNumber}",
                  flatten: true,
                  optional: true
                )
              }
            } catch (Exception error) {
              echo "Historical dashboard artifacts unavailable; this build will render without historical trends: ${error.message}"
            }

            catchError(buildResult: 'FAILURE', stageResult: 'FAILURE', catchInterruptions: false) {
              try {
                generateDashboard()
              } catch (Exception error) {
                generationStatus = stageErrorStatus(error)
                throw error
              }
            }
          } finally {
            recordStage('dashboard-generation', 'Dashboard generation', generationStatus, generationStartedAt)
          }

          try {
            generateDashboard()
          } catch (Exception error) {
            currentBuild.result = 'FAILURE'
            echo "Dashboard refresh after stage recording failed: ${error.message}"
          }
        }

        stage('Report Publication') {
          long publicationStartedAt = System.currentTimeMillis()
          String publicationStatus = 'SUCCESS'
          def publishAction = { String label, Closure action ->
            try {
              action()
            } catch (Exception error) {
              publicationStatus = stageErrorStatus(error)
              currentBuild.result = publicationStatus == 'ABORTED' ? 'ABORTED' : 'FAILURE'
              echo "${label} failed: ${error.message}"
            }
          }

          publishAction('JUnit publication', {
            junit allowEmptyResults: true, testResults: 'reports/*-junit.xml'
          })

          def resultPaths = ['api', 'ui'].collect { "allure-results/${it}-${env.BUILD_NUMBER}" }
            .findAll { fileExists(it) }
          if (resultPaths) {
            publishAction('Allure publication', {
              allure includeProperties: false, results: resultPaths.collect { [path: it] }
            })
          }

          if (expectedSuites.contains('api')) {
            publishAction('API Playwright publication', {
              publishHTML(target: [
                allowMissing: true,
                alwaysLinkToLastBuild: true,
                keepAll: true,
                reportDir: "playwright-report/api-${env.BUILD_NUMBER}",
                reportFiles: 'index.html',
                reportName: 'Playwright API Report'
              ])
            })
          }
          if (expectedSuites.contains('ui')) {
            publishAction('UI Playwright publication', {
              publishHTML(target: [
                allowMissing: true,
                alwaysLinkToLastBuild: true,
                keepAll: true,
                reportDir: "playwright-report/ui-${env.BUILD_NUMBER}",
                reportFiles: 'index.html',
                reportName: 'Playwright UI Report'
              ])
            })
          }

          try {
            generateDashboard()
          } catch (Exception error) {
            currentBuild.result = 'FAILURE'
            echo "Final dashboard generation reported validation errors: ${error.message}"
          }

          publishAction('QA dashboard publication', {
            publishHTML(target: [
              allowMissing: false,
              alwaysLinkToLastBuild: true,
              keepAll: true,
              reportDir: 'reports/dashboard',
              reportFiles: 'index.html',
              reportName: 'QA Automation Dashboard'
            ])
          })
          recordStage('report-publication', 'Report publication', publicationStatus, publicationStartedAt)
          if (publicationStatus == 'FAILURE') {
            try {
              generateDashboard()
            } catch (Exception error) {
              echo "Could not refresh dashboard data after publication failure: ${error.message}"
            }
            catchError(buildResult: 'FAILURE', stageResult: 'FAILURE', catchInterruptions: false) {
              error('QA report publication failed; see the messages above.')
            }
          }
        }

        try {
          generateDashboard()
        } catch (Exception error) {
          currentBuild.result = 'FAILURE'
          echo "Final dashboard refresh failed: ${error.message}"
        }

        try {
          def dashboard = new JsonSlurperClassic().parseText(readFile('reports/dashboard/dashboard.json'))
          def totals = dashboard.tests
          currentBuild.description = "${dashboard.build.status} | ${totals.passed}/${totals.total} passed, ${totals.failed} failed, ${totals.skipped} skipped | ${dashboard.build.targetEnvironment}"
        } catch (Exception error) {
          currentBuild.result = 'FAILURE'
          echo "Could not set the build summary because dashboard JSON is unavailable: ${error.message}"
        }

        try {
          publishHTML(target: [
            allowMissing: false,
            alwaysLinkToLastBuild: true,
            keepAll: true,
            reportDir: 'reports/dashboard',
            reportFiles: 'index.html',
            reportName: 'QA Automation Dashboard'
          ])
        } catch (Exception error) {
          currentBuild.result = 'FAILURE'
          echo "Final QA dashboard publication failed: ${error.message}"
          try {
            generateDashboard()
          } catch (Exception generationError) {
            echo "Could not refresh dashboard JSON after final publication failure: ${generationError.message}"
          }
        }

        try {
          archiveArtifacts(
            allowEmptyArchive: true,
            artifacts: 'allure-results/**,playwright-report/**,reports/**,test-results/**',
            fingerprint: true
          )
        } catch (Exception error) {
          currentBuild.result = 'FAILURE'
          echo "Report artifact archiving failed: ${error.message}"
        }
      }
    }
    failure {
      echo 'Tests or a required quality/reporting gate failed. Review the dashboard, JUnit, Allure, Playwright, and archived diagnostic artifacts.'
    }
    cleanup {
      sh 'docker compose --profile api --profile ui --profile smoke --profile regression --profile mock-ci down --remove-orphans || true'
      script {
        String result = currentBuild.currentResult ?: 'FAILURE'
        String state = result == 'SUCCESS' ? 'success' : result == 'ABORTED' ? 'error' : 'failure'
        String description = result == 'SUCCESS'
          ? 'Tests and quality gates passed'
          : "Jenkins QA pipeline ${result.toLowerCase()}"
        publishGithubCommitStatus(state, description)
      }
    }
  }
}
